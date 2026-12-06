import "server-only";

/**
 * ÚNICO punto de llamada al proveedor de embeddings de IMAGEN (búsqueda
 * por foto, fase 2). Ni OpenAI ni Anthropic ofrecen embeddings de imagen,
 * así que esta pieza usa un proveedor con modelo visual (CLIP/multimodal):
 *
 * - VOYAGE_API_KEY -> Voyage AI, modelo voyage-multimodal-3 (1024 dims)
 * - JINA_API_KEY   -> Jina AI, modelo jina-clip-v2 (1024 dims)
 *
 * El modelo se puede fijar con IMAGE_EMBED_MODEL. La dimensión (1024) es
 * la que espera la migración de pgvector; si un futuro proveedor diera
 * otra dimensión, hay que ajustar la migración y esta constante juntos.
 *
 * Sin clave: `isImageEmbedConfigured()` devuelve false y `embedImage()`
 * devuelve null; el endpoint responde «no configurado» con honestidad y
 * el script de indexación se detiene reportando el bloqueador. Nunca se
 * fingen vectores ni resultados.
 */

export const IMAGE_EMBED_DIMENSIONS = 1024;

const EMBED_TIMEOUT_MS = 25_000;

/**
 * Normalización previa a CUALQUIER llamada al proveedor (corregido el
 * 2026-12-06 tras el fallo en vivo de Jose: su foto de un videoportero
 * Epcom en la mano devolvió «Algo falló buscando por foto» en
 * producción). Causa demostrada en los logs de Vercel (request
 * xqzfq-1796566344598): Voyage rechazó la imagen con un 400 —
 * «The image resolution is not within the permitted range» — porque la
 * foto original del iPhone supera el límite documentado del API de
 * 16 millones de píxeles por imagen, y el servicio trataba el fallo de
 * la vista completa como fatal sin probar los recortes.
 *
 * Antes de embeber una imagen en bytes se garantiza que el proveedor la
 * acepta:
 * - Si supera 12 Mpx (margen bajo el límite de 16 Mpx) o su lado mayor
 *   pasa de 2048 px, se reduce a un máximo de 2048 px por lado y se
 *   re-codifica a JPEG. El modelo visual trabaja muy por debajo de esa
 *   resolución, así que la reducción no degrada la coincidencia (las
 *   fotos del índice son de 1200×1200).
 * - Si trae orientación EXIF distinta de 1 (retratos de teléfono), la
 *   orientación se hornea en los píxeles: el navegador sí la aplica al
 *   generar los recortes, pero el archivo original viaja crudo y un
 *   decodificador que ignore el EXIF embebería la foto de lado.
 * - Si la imagen ya cumple, viaja intacta. Si sharp falla por cualquier
 *   motivo, se envía el original: la degradación por vistas del
 *   servicio sigue protegiendo la búsqueda.
 */
const MAX_PROVIDER_PIXELS = 12_000_000;
const MAX_PROVIDER_DIMENSION = 2048;

type NormalizedImage = { base64: string; mimeType: string };

async function normalizeImageForProvider(
  input: EmbedImageInput,
): Promise<NormalizedImage | null> {
  if (!input.base64) return null;
  try {
    const sharp = (await import("sharp")).default;
    const buffer = Buffer.from(input.base64, "base64");
    const meta = await sharp(buffer).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (!width || !height) return null;
    const pixels = width * height;
    const needsResize =
      pixels > MAX_PROVIDER_PIXELS ||
      Math.max(width, height) > MAX_PROVIDER_DIMENSION;
    const needsRotation = (meta.orientation ?? 1) !== 1;
    if (!needsResize && !needsRotation) return null;
    let pipeline = sharp(buffer).rotate();
    if (needsResize) {
      pipeline = pipeline.resize({
        width: MAX_PROVIDER_DIMENSION,
        height: MAX_PROVIDER_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      });
    }
    const out = await pipeline.jpeg({ quality: 90 }).toBuffer();
    return { base64: out.toString("base64"), mimeType: "image/jpeg" };
  } catch (error) {
    console.error("[image-embed] normalización falló, se envía el original:", error);
    return null;
  }
}

export function getImageEmbedProvider(): "voyage" | "jina" | null {
  if (process.env.VOYAGE_API_KEY?.trim()) return "voyage";
  if (process.env.JINA_API_KEY?.trim()) return "jina";
  return null;
}

export function isImageEmbedConfigured(): boolean {
  return getImageEmbedProvider() !== null;
}

export function getImageEmbedModel(): string | null {
  const provider = getImageEmbedProvider();
  if (!provider) return null;
  const override = process.env.IMAGE_EMBED_MODEL?.trim();
  if (override) return override;
  return provider === "voyage" ? "voyage-multimodal-3" : "jina-clip-v2";
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), EMBED_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export type EmbedImageInput = {
  base64?: string;
  mimeType?: string;
  url?: string;
};

async function embedWithVoyage(
  apiKey: string,
  model: string,
  input: EmbedImageInput,
): Promise<number[] | null> {
  const content = input.url
    ? { type: "image_url", image_url: input.url }
    : {
        type: "image_base64",
        image_base64: `data:${input.mimeType ?? "image/jpeg"};base64,${input.base64 ?? ""}`,
      };
  const res = await fetchWithTimeout(
    "https://api.voyageai.com/v1/multimodalembeddings",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        inputs: [{ content: [content] }],
        input_type: "document",
      }),
    },
  );
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error(`[image-embed] Voyage rechazó la llamada (${res.status}): ${detail.slice(0, 300)}`);
    return null;
  }
  const json = (await res.json().catch(() => null)) as {
    data?: Array<{ embedding?: number[] }>;
  } | null;
  const embedding = json?.data?.[0]?.embedding;
  return Array.isArray(embedding) && embedding.length === IMAGE_EMBED_DIMENSIONS
    ? embedding
    : null;
}

async function embedWithJina(
  apiKey: string,
  model: string,
  input: EmbedImageInput,
): Promise<number[] | null> {
  const image = input.url ?? input.base64 ?? "";
  const res = await fetchWithTimeout("https://api.jina.ai/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      input: [{ image }],
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error(`[image-embed] Jina rechazó la llamada (${res.status}): ${detail.slice(0, 300)}`);
    return null;
  }
  const json = (await res.json().catch(() => null)) as {
    data?: Array<{ embedding?: number[] }>;
  } | null;
  const embedding = json?.data?.[0]?.embedding;
  return Array.isArray(embedding) && embedding.length === IMAGE_EMBED_DIMENSIONS
    ? embedding
    : null;
}

/**
 * Embebe una imagen (base64 o URL). Devuelve null si no hay proveedor
 * configurado o si la llamada falla. Las imágenes en bytes se
 * normalizan antes (resolución y orientación EXIF) para que el
 * proveedor nunca las rechace por formato; las URL viajan tal cual
 * (el índice del catálogo son plantillas de 1200×1200 sin EXIF).
 */
export async function embedImage(
  input: EmbedImageInput,
): Promise<number[] | null> {
  const provider = getImageEmbedProvider();
  const model = getImageEmbedModel();
  if (!provider || !model) return null;
  const effective = (await normalizeImageForProvider(input)) ?? input;
  try {
    if (provider === "voyage") {
      return await embedWithVoyage(
        process.env.VOYAGE_API_KEY!.trim(),
        model,
        effective,
      );
    }
    return await embedWithJina(process.env.JINA_API_KEY!.trim(), model, effective);
  } catch (error) {
    console.error("[image-embed] error llamando al proveedor:", error);
    return null;
  }
}
