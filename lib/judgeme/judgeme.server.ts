import "server-only";

/**
 * Integración de servidor con Judge.me (Etapa 3 del programa de mejoras,
 * 2026-12-12; desbloqueada cuando Jose guardó el token en Vercel).
 *
 * Hechos de la API v1 verificados contra la documentación oficial y la
 * tienda real:
 * - `GET /api/v1/reviews` (JSON crudo) exige el token PRIVADO. Con el
 *   token PÚBLICO (`JUDGEME_API_TOKEN`, guardado como Secret en Vercel)
 *   la lectura oficial para escaparate son los endpoints de widgets:
 *   `GET /api/v1/widgets/product_review?shop_domain=…&id=<id externo de
 *   Shopify>` devuelve el HTML saneado del widget, del que se extraen
 *   promedio, conteo y la lista (ver `parse.ts`). Es la misma pieza que
 *   Judge.me mantiene en el metafield `judgeme.widget` de cada producto.
 * - Judge.me asocia las reseñas por el id numérico de producto de
 *   Shopify: el mapa SKU → id vive en `shopify-product-ids.json`
 *   (regenerable con `scripts/generate-judgeme-product-ids.mjs`).
 * - `POST /api/v1/reviews` crea reseñas web SIN autorización (es el
 *   formulario público); el token solo hace falta para enviar `ip_addr`.
 *   La tienda tiene `disable_web_reviews=false` y la verificación por
 *   correo del reseñante está activa (`review_verification_email_status
 *   =always` en sus ajustes), así que Judge.me le pide confirmar por
 *   correo antes de publicar.
 *
 * Caché: el HTML del widget se cachea por producto con la misma
 * disciplina del sitio (unstable_cache + tag, como `withCatalogCache`),
 * con revalidación de 15 minutos: la ficha (pub) es ISR y esta lectura
 * no la frena ni rompe el árbol cacheado. Las reseñas son públicas por
 * naturaleza: este módulo jamás toca precios ni datos de compañía.
 */
import { unstable_cache } from "next/cache";
import productIdsJson from "./shopify-product-ids.json";
import { extractJudgemeHtml, parseJudgemeWidgetHtml } from "./parse";
import type {
  JudgemeProductReviews,
  JudgemeSummary,
} from "./types";

export type {
  JudgemeProductReviews,
  JudgemeReview,
  JudgemeSummary,
} from "./types";

const API_BASE = "https://api.judge.me/api/v1";
const SHOP_DOMAIN_FALLBACK = "n0e134-e0.myshopify.com";
export const JUDGEME_CACHE_TAG = "judgeme";
const REVALIDATE_SECONDS = 900;

const PRODUCT_IDS = productIdsJson as Record<string, number>;

/** Id numérico de Shopify para un SKU del catálogo (null si no consta). */
export function getShopifyProductIdForSku(
  sku: string | null | undefined,
): number | null {
  if (!sku) return null;
  const id = PRODUCT_IDS[sku.trim()];
  return typeof id === "number" && id > 0 ? id : null;
}

function shopDomain(): string {
  const raw = process.env.SHOPIFY_STORE_DOMAIN?.trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  return raw || SHOP_DOMAIN_FALLBACK;
}

function apiToken(): string | null {
  const token = process.env.JUDGEME_API_TOKEN?.trim();
  return token ? token : null;
}

async function fetchWidgetHtmlUncached(
  shopifyId: number,
  domain: string,
  token: string,
): Promise<string | null> {
  try {
    const url =
      `${API_BASE}/widgets/product_review` +
      `?shop_domain=${encodeURIComponent(domain)}&id=${shopifyId}`;
    const res = await fetch(url, {
      headers: {
        "X-Api-Token": token,
        Accept: "application/json, text/html",
      },
      // La caché la pone unstable_cache; la petición en sí no se cachea
      // a nivel fetch para no duplicar capas.
      cache: "no-store",
    });
    if (!res.ok) return null;
    const payload = await res.text();
    return extractJudgemeHtml(payload);
  } catch {
    return null;
  }
}

const fetchWidgetHtmlCached = unstable_cache(
  fetchWidgetHtmlUncached,
  ["judgeme-widget-html-v1"],
  { revalidate: REVALIDATE_SECONDS, tags: [JUDGEME_CACHE_TAG] },
);

async function getProductReviewsByShopifyId(
  shopifyId: number,
): Promise<JudgemeProductReviews | null> {
  const token = apiToken();
  if (!token) return null;
  try {
    const html = await fetchWidgetHtmlCached(shopifyId, shopDomain(), token);
    if (!html) return null;
    return parseJudgemeWidgetHtml(html);
  } catch {
    return null;
  }
}

/**
 * Reseñas Judge.me de un producto del catálogo (por SKU).
 * null = no se pudo resolver (SKU sin id de Shopify, sin token o
 * Judge.me no responde); un objeto con count 0 = resuelto, sin reseñas.
 */
export async function getJudgemeProductReviews(
  sku: string | null | undefined,
): Promise<JudgemeProductReviews | null> {
  const shopifyId = getShopifyProductIdForSku(sku);
  if (!shopifyId) return null;
  return getProductReviewsByShopifyId(shopifyId);
}

/**
 * Resúmenes (promedio + conteo) para tarjetas, por SKU. Solo incluye los
 * SKU que se pudieron resolver; el llamante trata la ausencia como
 * «sin reseñas que mostrar».
 */
export async function getJudgemeSummaries(
  skus: string[],
): Promise<Map<string, JudgemeSummary>> {
  const result = new Map<string, JudgemeSummary>();
  const unique = [...new Set(skus.map((s) => s?.trim()).filter(Boolean))];
  const CONCURRENCY = 6;
  for (let i = 0; i < unique.length; i += CONCURRENCY) {
    const batch = unique.slice(i, i + CONCURRENCY);
    const resolved = await Promise.all(
      batch.map(async (sku) => {
        const reviews = await getJudgemeProductReviews(sku);
        return reviews
          ? ([sku, { average: reviews.average, count: reviews.count }] as const)
          : null;
      }),
    );
    for (const entry of resolved) {
      if (entry) result.set(entry[0], entry[1]);
    }
  }
  return result;
}

/**
 * Adjunta `judgeme_summary` a una lista de productos de vitrina (DTO).
 * Nunca lanza: si Judge.me no responde, los productos vuelven intactos.
 */
export async function attachJudgemeSummaries<
  T extends { sku: string; judgeme_summary?: JudgemeSummary | null },
>(products: T[]): Promise<T[]> {
  if (!products.length) return products;
  try {
    const summaries = await getJudgemeSummaries(
      products.map((p) => p.sku),
    );
    if (!summaries.size) return products;
    for (const product of products) {
      const summary = summaries.get(product.sku.trim());
      if (summary) product.judgeme_summary = summary;
    }
  } catch {
    // Degradación silenciosa: sin resúmenes, las tarjetas no pintan nada.
  }
  return products;
}

export type SubmitJudgemeReviewInput = {
  shopifyId: number;
  name: string;
  email: string;
  rating: number;
  title?: string | null;
  body: string;
  ip?: string | null;
};

export type SubmitJudgemeReviewResult = {
  ok: boolean;
  /** Código HTTP de Judge.me (0 si ni siquiera respondió). */
  status: number;
};

/**
 * Crea una reseña web en Judge.me (POST /api/v1/reviews). Es el
 * formulario público de Judge.me: no requiere autorización y la tienda
 * lo tiene habilitado; Judge.me le envía al reseñante el correo de
 * verificación antes de publicar (`review_verification_email_status`).
 */
export async function submitJudgemeReview(
  input: SubmitJudgemeReviewInput,
): Promise<SubmitJudgemeReviewResult> {
  const token = apiToken();
  const payload: Record<string, unknown> = {
    shop_domain: shopDomain(),
    platform: "shopify",
    id: input.shopifyId,
    name: input.name,
    email: input.email,
    rating: input.rating,
    body: input.body,
  };
  if (input.title) payload.title = input.title;
  if (input.ip && token) payload.ip_addr = input.ip;
  try {
    const res = await fetch(`${API_BASE}/reviews`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(token ? { "X-Api-Token": token } : {}),
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}
