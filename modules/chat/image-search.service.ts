import "server-only";

import type { Locale } from "@/components/i18n/translations";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import {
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
 * Búsqueda por foto (fase 2): embebe la foto del cliente y devuelve TODAS
 * las coincidencias del catálogo activo por encima del umbral de
 * similitud, ordenadas de mayor a menor parecido. Sin corte silencioso:
 * el total viaja en la respuesta y la interfaz pagina con «ver más».
 * Solo precios públicos; la foto del cliente se procesa en memoria y
 * nunca se guarda ni se publica.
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

function minSimilarity(): number {
  const raw = Number(process.env.IMAGE_SEARCH_MIN_SIMILARITY);
  return Number.isFinite(raw) && raw > 0 && raw < 1 ? raw : 0.7;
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

export async function searchProductsByImage(
  req: Request,
  input: { base64: string; mimeType: string },
  locale: Locale,
): Promise<ImageSearchResult> {
  const ip = getClientIp(req);
  if (!checkRateLimit(`image-search-ip:${ip}`, 12, 10 * 60 * 1000)) {
    throw new ImageSearchRateLimitError();
  }
  if (!isImageEmbedConfigured()) {
    throw new ImageSearchNotConfiguredError();
  }

  const embedding = await embedImage({
    base64: input.base64,
    mimeType: input.mimeType,
  });
  if (!embedding) throw new ImageSearchProviderError();

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("match_product_images", {
    p_embedding: `[${embedding.join(",")}]`,
    p_min_similarity: minSimilarity(),
    p_limit: MAX_MATCHES,
  });
  if (error) {
    // Sin la migración aplicada (o sin embeddings indexados) la búsqueda
    // no puede responder: se reporta como no configurada, sin inventar.
    console.error("[image-search] RPC match_product_images falló:", error.message);
    throw new ImageSearchNotConfiguredError();
  }

  const rows = (data ?? []) as Array<{
    product_id: string;
    similarity: number;
  }>;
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
