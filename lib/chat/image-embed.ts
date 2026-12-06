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
 * configurado o si la llamada falla.
 */
export async function embedImage(
  input: EmbedImageInput,
): Promise<number[] | null> {
  const provider = getImageEmbedProvider();
  const model = getImageEmbedModel();
  if (!provider || !model) return null;
  try {
    if (provider === "voyage") {
      return await embedWithVoyage(
        process.env.VOYAGE_API_KEY!.trim(),
        model,
        input,
      );
    }
    return await embedWithJina(process.env.JINA_API_KEY!.trim(), model, input);
  } catch (error) {
    console.error("[image-embed] error llamando al proveedor:", error);
    return null;
  }
}
