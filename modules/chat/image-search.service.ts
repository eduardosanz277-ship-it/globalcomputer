import "server-only";

import type { Locale } from "@/components/i18n/translations";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import {
  buildWeakViews,
  embedImage,
  isImageEmbedConfigured,
} from "@/lib/chat/image-embed";
import { checkRateLimit, getClientIp } from "@/lib/chat/rate-limit";
import type { ChatProductCard } from "@/lib/chat/catalog-context";
import { getStorefrontProductsInOrder } from "@/modules/catalog/storefront-catalog.service";
import {
  storefrontLocalizedText,
  storefrontPrimaryImageUrl,
  storefrontProductDisplayName,
  type StorefrontProduct,
} from "@/modules/catalog/storefront-product.shared";

/**
 * Búsqueda por foto (fase 2): embebe la foto del cliente y devuelve las
 * coincidencias del catálogo activo ordenadas de mayor a menor parecido.
 * Solo precios públicos; la foto del cliente se procesa en memoria y
 * nunca se guarda ni se publica.
 *
 * MECANISMO (corregido el 2026-12-06 tras dos fallos en vivo de Jose; la
 * versión anterior embebía solo la imagen completa con un umbral único
 * de 0.85 y devolvía vacío ante fotos reales de cliente):
 *
 * - MODO FUERTE: si la imagen completa alcanza una coincidencia fuerte
 *   (≥ 0.90; las fotos limpias, de otro ángulo o instaladas del catálogo
 *   puntúan 0.93–1.00 contra su familia), manda la imagen completa con
 *   el umbral fuerte histórico (0.85). Comportamiento probado, sin
 *   cambios.
 * - MODO DÉBIL: si la imagen completa no llega a 0.90, la foto es de la
 *   clase «cliente real» (la caja del producto en un estante, un
 *   pantallazo de una ficha, una escena cargada, el producto en la
 *   mano): el embedding completo queda dominado por el entorno
 *   (medido: caja PTZ 0.77, pantallazo de kit 0.64, caja turret en la
 *   mano 0.63–0.70 según el encuadre, con la familia correcta arriba
 *   pero bajo el umbral). El SERVIDOR genera las vistas desde la foto
 *   completa (recortes centrales 80%/65% y cuadrantes del 62%, donde
 *   cae el producto cuando no está centrado) y se fusiona por MÁXIMO
 *   por producto entre todas las vistas, con un suelo de parecidos de
 *   0.65. Con datos: el pantallazo del kit KIT-IPC-D3683WD-RB-N
 *   encuentra su producto exacto primero con el recorte del 65%
 *   (0.8389; el mejor cuadrante contra un kit equivocado llega a
 *   0.787, por debajo), la caja PTZ devuelve PTZ Hikvision speed dome
 *   arriba (0.77) y la caja turret en la mano devuelve su familia
 *   turret (0.72 en encuadre cerrado, 0.67 vía cuadrante en el
 *   alejado). Los recortes cerrados (50%/35%) se midieron y se
 *   descartaron: inflan parecidos de otra unidad (0.90 contra el kit
 *   equivocado) y degradan las fotos limpias.
 * - VACÍO HONESTO: una foto de algo que la tienda no vende puntúa como
 *   máximo 0.37 en cualquier vista (medido con una foto de un perro),
 *   muy por debajo del suelo débil de 0.70: sigue devolviendo vacío.
 * - SIN ERROR GENÉRICO POR UNA VISTA (segunda corrección del
 *   2026-12-06, fallo en vivo de las 09:09): la foto original del
 *   iPhone de Jose superaba el límite de 16 Mpx del proveedor y la
 *   vista completa era un punto único de fallo: la búsqueda moría con
 *   error aunque los recortes eran válidos. Ahora toda imagen se
 *   normaliza antes de embeber (lib/chat/image-embed.ts: máximo
 *   2048 px por lado, orientación EXIF horneada) y cada vista degrada
 *   por separado: si una falla, la búsqueda sigue con las demás.
 */

export class ImageSearchNotConfiguredError extends Error {
  readonly code = "IMAGE_SEARCH_NOT_CONFIGURED" as const;
  constructor() {
    super("IMAGE_SEARCH_NOT_CONFIGURED");
    this.name = "ImageSearchNotConfiguredError";
  }
}

export class ImageSearchRateLimitError extends Error {
  readonly code = "RATE_LIMIT" as const;
  constructor() {
    super("RATE_LIMIT");
    this.name = "ImageSearchRateLimitError";
  }
}

export class ImageSearchProviderError extends Error {
  readonly code = "IMAGE_SEARCH_PROVIDER" as const;
  constructor() {
    super("IMAGE_SEARCH_PROVIDER");
    this.name = "ImageSearchProviderError";
  }
}

export type ImageSearchResultCard = ChatProductCard & {
  similarity: number;
  highlights: string[];
};

export type ImageSearchResult = {
  results: ImageSearchResultCard[];
  total: number;
  distinguishingQuestion: string | null;
};

const MAX_MATCHES = 100;

/** Tope de resultados del modo débil: parecidos útiles, no el catálogo. */
const WEAK_MAX_RESULTS = 40;

/**
 * Piso de consulta al RPC: se pide la lista amplia (0.30) y el corte por
 * modo se decide en código con los datos de todas las vistas.
 */
const RPC_FLOOR = 0.3;

/**
 * Si la mejor coincidencia de la imagen completa llega a 0.90, la foto
 * es «limpia» (producto reconocible en todo el encuadre) y manda el modo
 * fuerte. Medido 2026-12-06: fotos limpias/de otro ángulo/instaladas
 * puntúan 0.93+ en imagen completa; caja en estante 0.77–0.81 y
 * pantallazo 0.64 quedan por debajo y pasan al modo débil.
 */
const STRONG_TRIGGER_SIMILARITY = 0.9;

function minSimilarity(): number {
  const raw = Number(process.env.IMAGE_SEARCH_MIN_SIMILARITY);
  // 0.85: por debajo de ~0.85 el modelo devuelve "parecidos" débiles de otro
  // formato (una turret real devolvía bullets a 0.79-0.80 con el índice
  // incompleto); con el índice completo los aciertos legítimos del
  // catálogo puntúan 0.90+ incluso con otra foto del modelo.
  return Number.isFinite(raw) && raw > 0 && raw < 1 ? raw : 0.85;
}

function weakMinSimilarity(): number {
  const raw = Number(process.env.IMAGE_SEARCH_WEAK_MIN_SIMILARITY);
  // 0.65: suelo del modo débil (fotos de caja/pantallazo/escena/en la
  // mano). Mediciones del 2026-12-06 con las vistas del servidor: la
  // familia correcta de las consultas reales puntúa 0.71–0.84 en
  // encuadres normales (caja PTZ 0.77, pantallazo del kit 0.84,
  // videoportero en la mano 0.73) y 0.66–0.67 en el encuadre más duro
  // medido (la caja turret alejada, rescatada por el cuadrante donde
  // cae el producto); una foto de algo que la tienda no vende llega
  // como máximo a 0.37 en cualquier vista (perro: ≤0.11 en completa y
  // recortes, 0.26 en su peor cuadrante). La banda 0.37–0.62 está
  // vacía: el suelo admite la familia real sin acercarse al ruido.
  return Number.isFinite(raw) && raw > 0 && raw < 1 ? raw : 0.65;
}

const HIGHLIGHT_GENERAL_RE =
  /resoluci|megap[ií]xel|lente|lens|zoom|tipo|type|focal|apertura|aperture|sensor|montura|mount/i;

function buildHighlights(
  product: StorefrontProduct,
  locale: Locale,
): string[] {
  const highlights: string[] = [];
  const typeName = product.category_name
    ? storefrontLocalizedText(locale, product.category_name, product.category_name_en)
    : null;
  if (typeName) highlights.push(typeName);

  const specifics = product.characteristic_specifics ?? [];
  const preferred = specifics.filter((s) =>
    HIGHLIGHT_GENERAL_RE.test(`${s.general_name} ${s.general_name_en ?? ""}`),
  );
  const rest = specifics.filter((s) => !preferred.includes(s));
  for (const specific of [...preferred, ...rest]) {
    if (highlights.length >= 3) break;
    if (!specific.value) continue;
    const label = storefrontLocalizedText(
      locale,
      specific.name,
      specific.name_en,
    );
    const entry = `${label}: ${specific.value}`;
    if (!highlights.includes(entry)) highlights.push(entry);
  }
  return highlights;
}

/**
 * Cuando los primeros candidatos se parecen mucho entre sí, formula una
 * pregunta que los distingue usando diferencias REALES de sus fichas
 * (p. ej. lente fijo o motorizado). Sin diferencias documentadas, null.
 */
function buildDistinguishingQuestion(
  top: Array<{ product: StorefrontProduct; similarity: number }>,
  locale: Locale,
): string | null {
  if (top.length < 2) return null;
  const [first, second] = top;
  if (first.similarity - second.similarity > 0.02) return null;

  const close = top
    .filter((item) => first.similarity - item.similarity <= 0.02)
    .slice(0, 4);
  if (close.length < 2) return null;

  const generalOrder: string[] = [];
  const valuesByGeneral = new Map<string, Map<string, Set<string>>>();
  for (const { product } of close) {
    for (const specific of product.characteristic_specifics ?? []) {
      if (!specific.value) continue;
      const general = storefrontLocalizedText(
        locale,
        specific.general_name,
        specific.general_name_en,
      );
      if (!valuesByGeneral.has(general)) {
        valuesByGeneral.set(general, new Map());
        generalOrder.push(general);
      }
      const byProduct = valuesByGeneral.get(general)!;
      if (!byProduct.has(product.id)) byProduct.set(product.id, new Set());
      byProduct.get(product.id)!.add(specific.value);
    }
  }

  const preferredOrder = generalOrder.sort((a, b) => {
    const score = (name: string) => (HIGHLIGHT_GENERAL_RE.test(name) ? 0 : 1);
    return score(a) - score(b);
  });

  for (const general of preferredOrder) {
    const byProduct = valuesByGeneral.get(general)!;
    if (byProduct.size < 2) continue;
    const distinct = new Set<string>();
    for (const values of byProduct.values()) {
      for (const value of values) {
        if (value.length <= 40) distinct.add(value);
      }
    }
    if (distinct.size < 2 || distinct.size > 3) continue;
    const options = [...distinct];
    const list =
      options.length === 2
        ? options.join(locale === "en" ? " or " : " o ")
        : `${options.slice(0, -1).join(", ")}${locale === "en" ? " or " : " o "}${options[options.length - 1]}`;
    return locale === "en"
      ? `To help you narrow it down: does the one in your photo have ${general.toLowerCase()} ${list}?`
      : `Para ayudarte a cerrar la elección: ¿la de tu foto tiene ${general.toLowerCase()} ${list}?`;
  }
  return null;
}

type MatchRow = { product_id: string; similarity: number };

async function matchRows(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  embedding: number[],
): Promise<MatchRow[]> {
  const { data, error } = await admin.rpc("match_product_images", {
    p_embedding: `[${embedding.join(",")}]`,
    p_min_similarity: RPC_FLOOR,
    p_limit: MAX_MATCHES,
  });
  if (error) {
    // Sin la migración aplicada (o sin embeddings indexados) la búsqueda
    // no puede responder: se reporta como no configurada, sin inventar.
    console.error("[image-search] RPC match_product_images falló:", error.message);
    throw new ImageSearchNotConfiguredError();
  }
  return (data ?? []) as MatchRow[];
}

export async function searchProductsByImage(
  req: Request,
  input: {
    base64: string;
    mimeType: string;
    /** Recortes centrales de la misma foto (80% y 65%) que puede
     * mandar el navegador; en el modo débil se fusionan como vistas
     * extra, pero las vistas principales las genera el servidor. */
    variants?: Array<{ base64: string; mimeType: string }>;
  },
  locale: Locale,
): Promise<ImageSearchResult> {
  const ip = getClientIp(req);
  if (!checkRateLimit(`image-search-ip:${ip}`, 12, 10 * 60 * 1000)) {
    throw new ImageSearchRateLimitError();
  }
  if (!isImageEmbedConfigured()) {
    throw new ImageSearchNotConfiguredError();
  }

  const admin = createSupabaseAdminClient();

  // DEGRADACIÓN POR VISTAS (corregido el 2026-12-06): ninguna vista es
  // un punto único de fallo. La versión anterior embebía primero la
  // foto completa y lanzaba ImageSearchProviderError si esa sola
  // llamada fallaba — así murió la búsqueda en vivo de Jose aunque los
  // recortes, válidos, viajaban en la misma petición. Ahora cada vista
  // (completa y recortes) se embebe y se consulta por separado; la
  // búsqueda sigue con las vistas que tenga, y solo si NINGUNA vista
  // produce embedding se reporta fallo del proveedor, y solo si TODAS
  // las consultas al índice fallan se reporta no configurado.
  let rpcAttempts = 0;
  let rpcFailures = 0;
  const matchRowsSafe = async (
    embedding: number[],
  ): Promise<MatchRow[] | null> => {
    rpcAttempts += 1;
    try {
      return await matchRows(admin, embedding);
    } catch (error) {
      if (error instanceof ImageSearchNotConfiguredError) {
        rpcFailures += 1;
        return null;
      }
      throw error;
    }
  };

  const fullEmbedding = await embedImage({
    base64: input.base64,
    mimeType: input.mimeType,
  });
  const fullRows = fullEmbedding ? await matchRowsSafe(fullEmbedding) : null;
  const fullTop = (fullRows ?? []).reduce(
    (max, row) => Math.max(max, Number(row.similarity)),
    0,
  );

  let rows: MatchRow[];
  if (fullRows && fullTop >= STRONG_TRIGGER_SIMILARITY) {
    // MODO FUERTE: la imagen completa reconoce el producto; manda su
    // ranking con el umbral histórico.
    const strong = minSimilarity();
    rows = fullRows
      .filter((row) => Number(row.similarity) >= strong)
      .slice(0, MAX_MATCHES);
  } else {
    // MODO DÉBIL: foto de cliente real (caja, pantallazo, escena, en la
    // mano). Se fusiona por máximo por producto entre TODAS las
    // vistas: la que mejor encuadra el producto manda. Las vistas las
    // genera el SERVIDOR desde la foto completa (recortes centrales
    // 80%/65% y cuadrantes del 62%: lib/chat/image-embed.ts), porque
    // los recortes del navegador son un camino frágil (si el navegador
    // no los genera o los genera con la orientación mal aplicada, el
    // modo débil se quedaba sin vistas); los que el navegador mande se
    // fusionan como extra. Si la vista completa falló al embeber o al
    // consultar, las demás vistas sostienen la búsqueda.
    const bestById = new Map<string, number>();
    const absorb = (list: MatchRow[]) => {
      for (const row of list) {
        const id = String(row.product_id);
        const sim = Number(row.similarity);
        if (sim > (bestById.get(id) ?? 0)) bestById.set(id, sim);
      }
    };
    let anyEmbedding = Boolean(fullEmbedding);
    if (fullRows) absorb(fullRows);
    const serverViews = await buildWeakViews({
      base64: input.base64,
      mimeType: input.mimeType,
    });
    const viewInputs: Array<{ base64: string; mimeType: string }> = [
      ...serverViews.map((view) => ({
        base64: view.base64 ?? "",
        mimeType: view.mimeType ?? "image/jpeg",
      })),
      ...(input.variants ?? []).slice(0, 2),
    ].filter((view) => view.base64.length > 0);
    if (viewInputs.length > 0) {
      const viewEmbeddings = await Promise.all(
        viewInputs.map((view) =>
          embedImage({ base64: view.base64, mimeType: view.mimeType }),
        ),
      );
      const viewRowsList = await Promise.all(
        viewEmbeddings.map((viewEmbedding) =>
          viewEmbedding ? matchRowsSafe(viewEmbedding) : Promise.resolve(null),
        ),
      );
      viewEmbeddings.forEach((viewEmbedding, i) => {
        if (!viewEmbedding) return;
        anyEmbedding = true;
        const viewRows = viewRowsList[i];
        if (viewRows) absorb(viewRows);
      });
    }
    if (!anyEmbedding) throw new ImageSearchProviderError();
    if (rpcAttempts > 0 && rpcFailures === rpcAttempts) {
      throw new ImageSearchNotConfiguredError();
    }
    const weak = weakMinSimilarity();
    rows = [...bestById.entries()]
      .map(([product_id, similarity]) => ({ product_id, similarity }))
      .filter((row) => row.similarity >= weak)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, WEAK_MAX_RESULTS);
  }

  if (rows.length === 0) {
    return { results: [], total: 0, distinguishingQuestion: null };
  }

  const ids = rows.map((row) => String(row.product_id));
  const similarityById = new Map(
    rows.map((row) => [String(row.product_id), Number(row.similarity)]),
  );
  const products = await getStorefrontProductsInOrder(ids);
  const productById = new Map(products.map((p) => [p.id, p]));

  const results: ImageSearchResultCard[] = [];
  for (const id of ids) {
    const product = productById.get(id);
    if (!product) continue;
    results.push({
      id: product.id,
      name: storefrontProductDisplayName(product, locale),
      sku: product.sku,
      brand: storefrontLocalizedText(
        locale,
        product.brand_name,
        product.brand_name_en,
      ),
      price: product.price_client,
      url: `/products/${product.slug}`,
      imageUrl: storefrontPrimaryImageUrl(product),
      similarity: similarityById.get(id) ?? 0,
      highlights: buildHighlights(product, locale),
    });
  }

  const topForQuestion = results.slice(0, 4).map((card) => ({
    product: productById.get(card.id)!,
    similarity: card.similarity,
  }));

  return {
    results,
    total: results.length,
    distinguishingQuestion: buildDistinguishingQuestion(topForQuestion, locale),
  };
}
