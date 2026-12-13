/**
 * Resolución SKU → variante de Shopify.
 *
 * Fuente principal: `sku-variant-map.json` (copia versionada del mapa
 * generado desde el catálogo de Shopify: 345 SKU). Si un SKU no está en el
 * mapa, `resolveShopifyVariantBySkuLive` lo busca en vivo en la Storefront
 * API con coincidencia exacta, así un producto recién creado en Shopify se
 * puede pagar sin regenerar el mapa ni redesplegar.
 *
 * Solo servidor: el mapa no debe viajar al navegador.
 */

import skuVariantMap from "@/lib/shopify/sku-variant-map.json";
import { storefrontFetch } from "@/lib/shopify/storefront-client";

export type ShopifyVariantMapping = {
  product_gid: string;
  variant_gid: string;
  title: string;
  price: string;
  status: string;
};

const map = skuVariantMap as Record<string, ShopifyVariantMapping>;

/** Índice secundario por SKU en minúsculas para tolerar diferencias de caja. */
const lowerIndex: Record<string, ShopifyVariantMapping> = {};
for (const [sku, entry] of Object.entries(map)) {
  const key = sku.trim().toLowerCase();
  if (!(key in lowerIndex)) lowerIndex[key] = entry;
}

export function resolveShopifyVariantBySku(
  sku: string | null | undefined,
): ShopifyVariantMapping | null {
  const clean = sku?.trim();
  if (!clean) return null;
  return map[clean] ?? lowerIndex[clean.toLowerCase()] ?? null;
}

export function hasShopifyVariantMapping(sku: string | null | undefined): boolean {
  return resolveShopifyVariantBySku(sku) !== null;
}

const LIVE_CATALOG_QUERY = `
  query($cursor: String) {
    products(first: 250, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        title
        variants(first: 100) {
          nodes {
            id
            sku
            availableForSale
            price { amount }
          }
        }
      }
    }
  }
`;

type LiveCatalogData = {
  products: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: {
      id: string;
      title: string;
      variants: {
        nodes: {
          id: string;
          sku: string;
          availableForSale: boolean;
          price: { amount: string };
        }[];
      };
    }[];
  };
};

/**
 * Mapa vivo completo SKU → variante, construido paginando TODO el
 * catálogo de la Storefront API: es la única vía determinista, porque la
 * búsqueda por texto de Shopify es parcial (un SKU con tokens comunes
 * devuelve otros modelos).
 *
 * Historia: hasta el 2026-12-13 el barrido se detenía a las 20 páginas
 * (2,000 productos), y todo producto creado después de esa posición
 * (CAME, DoorKing y parte de Hikvision, ~1,900 SKU) era imposible de
 * pagar en línea aunque estuviera ACTIVO en Shopify. Ahora se pagina
 * hasta agotar el catálogo, con un tope de seguridad muy por encima del
 * tamaño real de la tienda.
 *
 * Caché por proceso con TTL de 30 minutos y refresco en segundo plano
 * (stale-while-revalidate): vencido el mapa, las resoluciones siguen
 * usando el anterior mientras el nuevo se construye, así un producto
 * recién creado en Shopify entra sin redesplegar y sin bloquear el
 * checkout. Solo la primera carga de cada proceso espera al barrido.
 */
const LIVE_CATALOG_TTL_MS = 30 * 60 * 1000;
const LIVE_CATALOG_MAX_PAGES = 400; // 400 × 250 = 100,000 productos.

let liveCatalogCache: {
  catalog: Map<string, ShopifyVariantMapping>;
  loadedAt: number;
} | null = null;
let liveCatalogPromise: Promise<Map<string, ShopifyVariantMapping>> | null =
  null;

async function fetchFullLiveCatalog(): Promise<
  Map<string, ShopifyVariantMapping>
> {
  const catalog = new Map<string, ShopifyVariantMapping>();
  let cursor: string | null = null;
  for (let page = 0; page < LIVE_CATALOG_MAX_PAGES; page++) {
    const data: LiveCatalogData = await storefrontFetch<LiveCatalogData>(
      LIVE_CATALOG_QUERY,
      { cursor },
    );
    for (const product of data.products.nodes) {
      for (const variant of product.variants.nodes) {
        const key = variant.sku?.trim().toLowerCase();
        if (key && variant.availableForSale && !catalog.has(key)) {
          catalog.set(key, {
            product_gid: product.id,
            variant_gid: variant.id,
            title: product.title,
            price: variant.price.amount,
            status: "ACTIVE",
          });
        }
      }
    }
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return catalog;
}

function loadLiveCatalog(): Promise<Map<string, ShopifyVariantMapping>> {
  if (
    liveCatalogCache &&
    Date.now() - liveCatalogCache.loadedAt < LIVE_CATALOG_TTL_MS
  ) {
    return Promise.resolve(liveCatalogCache.catalog);
  }
  if (!liveCatalogPromise) {
    liveCatalogPromise = fetchFullLiveCatalog()
      .then((catalog) => {
        liveCatalogCache = { catalog, loadedAt: Date.now() };
        return catalog;
      })
      .finally(() => {
        // Si la carga falla, la promesa no queda en caché y el próximo
        // intento reintenta; el llamador decide el respaldo.
        liveCatalogPromise = null;
      });
  }
  // Con un mapa anterior disponible se sirve al instante y el refresco
  // sigue en segundo plano; sin mapa, toca esperar la primera carga.
  if (liveCatalogCache) {
    return Promise.resolve(liveCatalogCache.catalog);
  }
  return liveCatalogPromise;
}

/**
 * Resolución con respaldo en vivo: si el SKU no está en el mapa versionado
 * (producto creado en Shopify después de la última regeneración del mapa),
 * lo busca en el catálogo vivo completo de la Storefront API, con
 * coincidencia EXACTA de SKU. Sin coincidencia devuelve null, igual que
 * el mapa.
 */
export async function resolveShopifyVariantBySkuLive(
  sku: string | null | undefined,
): Promise<ShopifyVariantMapping | null> {
  const fromMap = resolveShopifyVariantBySku(sku);
  if (fromMap) return fromMap;

  const clean = sku?.trim();
  if (!clean) return null;

  try {
    const catalog = await loadLiveCatalog();
    return catalog.get(clean.toLowerCase()) ?? null;
  } catch {
    return null;
  }
}
