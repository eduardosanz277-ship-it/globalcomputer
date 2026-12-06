import "server-only";

/**
 * Lectura de la foto del cliente con un modelo de VISIÓN (cuarta
 * corrección de la búsqueda por foto, 2026-12-06, incidente n.º 3).
 *
 * Por qué existe: hay una clase de fotos reales de cliente que el
 * embedding visual solo NO puede resolver, medida en producción con la
 * batería de Jose:
 * - La caja blanca del Ajax Curtain Outdoor: el producto impreso en la
 *   caja es blanco sobre blanco (relieve), casi sin señal visual; el
 *   embedding devuelve vacío (0 resultados) aunque el modelo exacto
 *   está activo e indexado. La caja, sin embargo, trae el NOMBRE
 *   impreso y legible («Curtain Outdoor», «Jeweller», «AJAX»).
 * - El pantallazo de la caja PTZ devolvía UNA estación de puerta
 *   Hikvision (0.6663) como «parecido»: sin una noción de FAMILIA, el
 *   suelo de 0.65 admite intrusos de otra familia.
 *
 * Esta capa lee la foto (texto impreso de la caja, marca visible y
 * clasificación visual de la familia del producto fotografiado) y el
 * servicio la usa para (a) buscar por texto en el catálogo como vía
 * adicional y (b) FILTRAR los candidatos del embedding por coherencia
 * de familia antes de mostrarlos. Si la lectura falla o no está
 * configurada, devuelve null y la búsqueda sigue solo con la vía
 * visual, como antes: esta capa nunca es un punto único de fallo.
 *
 * Proveedor: OpenAI (la clave de Jose ya vive en Vercel para el chat).
 * Modelo por defecto gpt-4o (IMAGE_VISION_MODEL lo puede cambiar): la
 * lectura de texto pequeño y logotipos en relieve exige el modelo
 * completo, no el mini del chat de texto.
 */

export const PHOTO_FAMILIES = [
  "turret_camera",
  "bullet_camera",
  "dome_camera",
  "ptz_camera",
  "fisheye_camera",
  "box_camera",
  "camera_kit",
  "door_station",
  "indoor_monitor",
  "motion_detector",
  "door_contact",
  "glass_break",
  "smoke_detector",
  "flood_detector",
  "keypad",
  "remote_control",
  "alarm_hub",
  "siren",
  "recorder",
  "gate_operator",
  "barrier",
  "camera_mount",
  "network_device",
  "access_control",
  "other",
  "unknown",
] as const;

export type PhotoFamily = (typeof PHOTO_FAMILIES)[number];

export type PhotoRead = {
  isProductPhoto: boolean;
  brand: string | null;
  productNameText: string | null;
  modelText: string | null;
  seriesText: string | null;
  family: PhotoFamily;
  familyConfidence: number;
  visibleText: string[];
};

const VISION_TIMEOUT_MS = 30_000;
const VISION_MAX_DIMENSION = 1280;

export function isImageVisionConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

function visionModel(): string {
  return process.env.IMAGE_VISION_MODEL?.trim() || "gpt-4o";
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), VISION_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Reduce la foto para la llamada de visión (máx. 1280 px por lado,
 * orientación EXIF horneada): suficiente para leer el texto de una
 * caja y mucho más barata/rápida que el original del teléfono. Si
 * sharp falla, viaja el original.
 */
async function downscaleForVision(input: {
  base64: string;
  mimeType: string;
}): Promise<{ base64: string; mimeType: string }> {
  try {
    const sharp = (await import("sharp")).default;
    const buffer = Buffer.from(input.base64, "base64");
    const meta = await sharp(buffer).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (!width || !height) return input;
    const needsResize =
      Math.max(width, height) > VISION_MAX_DIMENSION;
    const needsRotation = (meta.orientation ?? 1) !== 1;
    if (!needsResize && !needsRotation) return input;
    let pipeline = sharp(buffer).rotate();
    if (needsResize) {
      pipeline = pipeline.resize({
        width: VISION_MAX_DIMENSION,
        height: VISION_MAX_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      });
    }
    const out = await pipeline.jpeg({ quality: 88 }).toBuffer();
    return { base64: out.toString("base64"), mimeType: "image/jpeg" };
  } catch (error) {
    console.error("[image-vision] reducción falló, se envía el original:", error);
    return input;
  }
}

const VISION_SYSTEM_PROMPT = `You identify the main product in a photo for a security-equipment store catalog search. The photo may be a product itself, its retail box, a product installed, a product held in a hand, or a screenshot of a webpage/app.

Rules:
- Identify the MAIN product only (the one the photo is about).
- SCREENSHOTS: if the image is a screenshot of a photo-search page, the product to identify is the one shown inside the upload/preview area near the top (the dashed-border box above the camera buttons), including any nested screenshot or product page shown inside that preview: if the preview shows a product page, the product is the one that page is about (use its title and SKU text). Anything displayed BELOW a results heading (for example "Productos parecidos a tu foto" or "similar products") is a search RESULT, not the query: never identify those products.
- Read any text printed on the product, its box, or (in a screenshot) the product title/SKU of the identified product, exactly as written: brand, product name, model/SKU code, series/line.
- "UNV" on a camera or box means brand Uniview. An embossed or relief logo molded into a plastic housing counts as visible brand; also use a distinctive industrial design you recognize (for example a CAME sliding-gate operator) for the brand, but only when you truly recognize it.
- Classify the product's family by what the product IS, not by what it works with: a wall bracket for a PTZ camera is a camera_mount, not a ptz_camera. A kit box showing several cameras and a recorder is a camera_kit.
- turret_camera vs dome_camera: a turret (eyeball) camera has an exposed ball lens that swivels in an open socket, with NO glass cover over it. A dome camera hides the lens behind a hemispherical transparent dome/bubble or a fixed vandal dome housing. Most white eyeball cameras printed on Hikvision/Uniview boxes are turret cameras.
- keypad vs indoor_monitor: a wall-mounted alarm control panel with a touchscreen and/or physical keys (for example Ajax KeyPad TouchScreen) is a keypad. indoor_monitor is only the indoor screen of a video intercom/doorbell system.
- If the photo shows no identifiable product (a pet, a person, a landscape, an empty room), set is_product_photo to false and family to "unknown".
- Do not guess a model code that is not legible. Only report text you can actually read.

Respond with a single JSON object, no extra text:
{
  "is_product_photo": boolean,
  "brand": string|null,
  "product_name_text": string|null,
  "model_text": string|null,
  "series_text": string|null,
  "family": one of ${JSON.stringify(PHOTO_FAMILIES)},
  "family_confidence": number between 0 and 1,
  "visible_text": array of short strings with the legible text fragments
}`;

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed || trimmed.toLowerCase() === "null") return null;
  return trimmed.slice(0, maxLength);
}

function parsePhotoRead(raw: string): PhotoRead | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const familyRaw = typeof parsed.family === "string" ? parsed.family : "unknown";
  const family = (PHOTO_FAMILIES as readonly string[]).includes(familyRaw)
    ? (familyRaw as PhotoFamily)
    : "unknown";
  const confidenceRaw = Number(parsed.family_confidence);
  const familyConfidence = Number.isFinite(confidenceRaw)
    ? Math.min(1, Math.max(0, confidenceRaw))
    : 0;
  const visibleText = Array.isArray(parsed.visible_text)
    ? parsed.visible_text
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 12)
    : [];
  return {
    isProductPhoto: parsed.is_product_photo !== false,
    brand: cleanText(parsed.brand, 60),
    productNameText: cleanText(parsed.product_name_text, 120),
    modelText: cleanText(parsed.model_text, 80),
    seriesText: cleanText(parsed.series_text, 80),
    family,
    familyConfidence,
    visibleText,
  };
}

/**
 * Recorte central del 50% de la foto, para la segunda mirada: el
 * producto (o el pantallazo anidado dentro de un pantallazo) suele
 * caer en el centro, y al doble de tamaño relativo el modelo lee el
 * texto pequeño y distingue el formato (turret frente a domo) que en
 * la foto completa se le escapa.
 */
export async function buildCenterCropForVision(input: {
  base64: string;
  mimeType: string;
}): Promise<{ base64: string; mimeType: string } | null> {
  try {
    const sharp = (await import("sharp")).default;
    const buffer = Buffer.from(input.base64, "base64");
    const meta = await sharp(buffer).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (!width || !height) return null;
    const cropW = Math.round(width * 0.5);
    const cropH = Math.round(height * 0.5);
    const out = await sharp(buffer)
      .rotate()
      .extract({
        left: Math.round((width - cropW) / 2),
        top: Math.round((height - cropH) / 2),
        width: cropW,
        height: cropH,
      })
      .jpeg({ quality: 90 })
      .toBuffer();
    return { base64: out.toString("base64"), mimeType: "image/jpeg" };
  } catch (error) {
    console.error("[image-vision] recorte central falló:", error);
    return null;
  }
}

export function mergePhotoReads(
  full: PhotoRead | null,
  crop: PhotoRead | null,
): PhotoRead | null {
  if (!full) return crop;
  if (!crop) return full;
  const cropWinsFamily = crop.familyConfidence >= full.familyConfidence;
  return {
    isProductPhoto: full.isProductPhoto || crop.isProductPhoto,
    brand: crop.brand ?? full.brand,
    productNameText: crop.productNameText ?? full.productNameText,
    modelText: crop.modelText ?? full.modelText,
    seriesText: crop.seriesText ?? full.seriesText,
    family: cropWinsFamily ? crop.family : full.family,
    familyConfidence: cropWinsFamily
      ? crop.familyConfidence
      : full.familyConfidence,
    visibleText: [...new Set([...crop.visibleText, ...full.visibleText])].slice(0, 12),
  };
}

/**
 * Lectura fusionada: foto completa y recorte central en paralelo, con
 * la fusión de mergePhotoReads. Es la lectura que usa la búsqueda.
 */
export async function readPhotoMerged(input: {
  base64: string;
  mimeType: string;
}): Promise<PhotoRead | null> {
  const crop = await buildCenterCropForVision(input);
  const [full, cropRead] = await Promise.all([
    readPhotoWithVision(input),
    crop ? readPhotoWithVision(crop) : Promise.resolve(null),
  ]);
  return mergePhotoReads(full, cropRead);
}

/**
 * Lee la foto con el modelo de visión. Devuelve null ante cualquier
 * fallo (sin clave, error del proveedor, JSON inválido): el llamador
 * continúa solo con la vía visual.
 */
export async function readPhotoWithVision(input: {
  base64: string;
  mimeType: string;
}): Promise<PhotoRead | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey || !input.base64) return null;
  try {
    const image = await downscaleForVision(input);
    const res = await fetchWithTimeout(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: visionModel(),
          temperature: 0,
          max_tokens: 700,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: VISION_SYSTEM_PROMPT },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "Identify the main product in this photo and read its printed text.",
                },
                {
                  type: "image_url",
                  image_url: {
                    url: `data:${image.mimeType};base64,${image.base64}`,
                    detail: "high",
                  },
                },
              ],
            },
          ],
        }),
      },
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(
        `[image-vision] OpenAI rechazó la llamada (${res.status}): ${detail.slice(0, 300)}`,
      );
      return null;
    }
    const json = (await res.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>;
    } | null;
    const content = json?.choices?.[0]?.message?.content?.trim();
    if (!content) return null;
    return parsePhotoRead(content);
  } catch (error) {
    console.error("[image-vision] error llamando al proveedor:", error);
    return null;
  }
}
