/**
 * Datos de la vía «Ya sé lo que necesito» (segunda vía de «Arma tu
 * sistema», Jose 2026-12-16): búsqueda por REFERENCIA contra el
 * catálogo real y navegación por las categorías vigentes.
 *
 * Ámbito cerrado por decisión de Jose: cámaras, alarmas y control
 * de acceso. El audio queda FUERA de esta vía (en el catálogo no
 * hay productos de audio; el servicio de audio se cotiza guiado).
 * Solo salen productos ACTIVOS de esas familias y solo su precio
 * PÚBLICO (price_client con el descuento de cliente vigente, que
 * es el precio que la tienda muestra): el precio de compañía nunca
 * sale de este servicio.
 */
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import { assertRemoteOk } from "@/lib/errors/rsc-network-error";
import { resolveStorefrontUnitPrice } from "@/lib/storefront-pricing";
import {
  getStorefrontProductsInOrder,
} from "@/modules/catalog/storefront-catalog.service";
import {
  storefrontDefaultVariant,
  storefrontPrimaryImageUrl,
  type StorefrontProduct,
} from "@/modules/catalog/storefront-product.shared";
import { listProductVariantsByProductIds } from "@/modules/catalog/storefront-product-variants.service";
import type { Locale } from "@/components/i18n/translations";
import {
  SELF_BUILD_STEP_SEARCH,
  filterProductsForStep,
  normalizeReference,
  type SelfBuildFamily,
  type SelfBuildPickStepId,
} from "@/components/services/self-build";

/** Categorías vigentes del catálogo (verificadas en Supabase). */
const CATEGORY = {
  cameras: "2c3f90cd-760e-4bb2-b4ed-36f35db16768",
  recorders: "3d5984e2-f5f6-44ea-a698-0d8843780db1",
  kits: "8d133d00-7a62-47a0-9128-eb4caef9f695",
  storage: "10d0819f-9993-43b3-85ee-be443b961dd4",
  alarms: "d75bb3c6-d105-4e79-b445-4c34147d014f",
  access: "7dd24e13-5e9e-4aa6-b0b3-a30f6d24424a",
  accessories: "146bb3ae-6577-4ea2-97f9-3d049bf22907",
} as const;

const FAMILY_BY_CATEGORY: Record<string, SelfBuildFamily> = {
  [CATEGORY.cameras]: "camaras",
  [CATEGORY.recorders]: "grabadores",
  [CATEGORY.kits]: "kits",
  [CATEGORY.storage]: "discos",
  [CATEGORY.alarms]: "alarmas",
  [CATEGORY.access]: "acceso",
  [CATEGORY.accessories]: "accesorios",
};

export type BuildSystemScope = "all" | "camaras" | "alarmas" | "acceso";

const SCOPE_CATEGORIES: Record<BuildSystemScope, string[]> = {
  all: Object.values(CATEGORY),
  camaras: [CATEGORY.cameras, CATEGORY.recorders, CATEGORY.kits, CATEGORY.storage],
  alarmas: [CATEGORY.alarms],
  acceso: [CATEGORY.access],
};

export type BuildSystemProduct = {
  id: string;
  sku: string;
  name: string;
  brand: string;
  family: SelfBuildFamily;
  /** Precio público unitario que muestra la tienda. */
  price: number;
  stock: number;
  imageUrl: string | null;
  slug: string;
  /** Canales del grabador según su ficha; null si no consta. */
  channels: number | null;
  hasVariants: boolean;
  defaultVariant: {
    sku: string;
    options: Record<string, string>;
    price: number;
  } | null;
};

type CandidateRow = {
  id: string;
  sku: string;
  name: string;
  name_en: string | null;
  category_id: string;
  stock: number;
  price_client: number;
};

const CANDIDATE_SELECT =
  "id, sku, name, name_en, category_id, stock, price_client";

/** Canales de un grabador desde su ficha oficial (tabla HTML de especificaciones) o su nombre. */
export function extractRecorderChannels(
  name: string,
  specificationsHtml: string | null,
): number | null {
  const fromSpecs = specificationsHtml
    ? specificationsHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
    : "";
  const patterns = [
    /(?:entrada de video(?:\s*ip)?|ip video input|video input)[^0-9]{0,40}?(\d{1,3})\s*(?:canales|channels)/i,
    /(\d{1,3})\s*(?:canales|channels)\b/i,
    /\b(\d{1,3})\s*CH\b/,
    /[- ](\d{1,3})CH\b/i,
  ];
  for (const source of [fromSpecs, name]) {
    if (!source) continue;
    for (const pattern of patterns) {
      const match = pattern.exec(source);
      if (match) {
        const n = Number.parseInt(match[1], 10);
        if (n >= 1 && n <= 256) return n;
      }
    }
  }
  return null;
}

async function channelsForRecorders(
  products: StorefrontProduct[],
): Promise<Map<string, number | null>> {
  const result = new Map<string, number | null>();
  const recorders = products.filter(
    (p) => FAMILY_BY_CATEGORY[p.category_id ?? ""] === "grabadores",
  );
  if (recorders.length === 0) return result;
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select("id, specifications, specifications_en")
    .in(
      "id",
      recorders.map((p) => p.id),
    );
  if (error) assertRemoteOk(error);
  const specsById = new Map(
    (data ?? []).map((row) => [
      String((row as { id: string }).id),
      row as { specifications: string | null; specifications_en: string | null },
    ]),
  );
  for (const product of recorders) {
    const specs = specsById.get(product.id);
    result.set(
      product.id,
      extractRecorderChannels(
        product.name,
        specs?.specifications ?? specs?.specifications_en ?? null,
      ),
    );
  }
  return result;
}

async function toBuildSystemProducts(
  products: StorefrontProduct[],
  locale: Locale,
): Promise<BuildSystemProduct[]> {
  if (products.length === 0) return [];
  const variantsByProduct = await listProductVariantsByProductIds(
    products.map((p) => p.id),
  );
  const channelsById = await channelsForRecorders(products);
  return products.map((product) => {
    const family =
      FAMILY_BY_CATEGORY[product.category_id ?? ""] ?? "accesorios";
    const imageUrl = storefrontPrimaryImageUrl(product);
    const variants = variantsByProduct.get(product.id) ?? [];
    const defaultVariant =
      variants.length > 0
        ? storefrontDefaultVariant(product, variants, imageUrl)
        : null;
    return {
      id: product.id,
      sku: product.sku,
      name:
        locale === "en"
          ? product.name_en?.trim() || product.name
          : product.name,
      brand: product.brand_name ?? "",
      family,
      price: defaultVariant
        ? resolveStorefrontUnitPrice(
            {
              price_client: defaultVariant.price_client,
              price_business: defaultVariant.price_business,
              discount_client_pct: product.discount_client_pct,
              discount_business_pct: product.discount_business_pct,
            },
            "client",
          )
        : resolveStorefrontUnitPrice(product, "client"),
      stock: defaultVariant ? defaultVariant.stock : product.stock,
      imageUrl,
      slug: product.slug,
      channels: channelsById.get(product.id) ?? null,
      hasVariants: variants.length > 0,
      defaultVariant: defaultVariant
        ? {
            sku: defaultVariant.sku,
            options: defaultVariant.option_values ?? {},
            price: resolveStorefrontUnitPrice(
              {
                price_client: defaultVariant.price_client,
                price_business: defaultVariant.price_business,
                discount_client_pct: product.discount_client_pct,
                discount_business_pct: product.discount_business_pct,
              },
              "client",
            ),
          }
        : null,
    };
  });
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

function scoreCandidate(
  row: CandidateRow,
  rawQuery: string,
  normalizedQuery: string,
  phrase: string,
): number {
  const skuNorm = normalizeReference(row.sku);
  let score = 0;
  if (skuNorm === normalizedQuery) score = 1000;
  else if (skuNorm.startsWith(normalizedQuery)) score = 500;
  else if (skuNorm.includes(normalizedQuery)) score = 300;
  const nameNorm = normalizeText(row.name);
  if (score === 0 && phrase && nameNorm.includes(phrase)) score = 200;
  if (score === 0) score = 100; // vino por el texto de búsqueda materializado
  if (row.stock > 0) score += 5;
  return score;
}

export type BuildSystemSearchResult = {
  exact: BuildSystemProduct | null;
  matches: BuildSystemProduct[];
  similars: BuildSystemProduct[];
};

/** Versiones similares de un producto: misma categoría, misma marca primero, precio cercano. */
async function findSimilars(
  source: CandidateRow,
  locale: Locale,
): Promise<BuildSystemProduct[]> {
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select(CANDIDATE_SELECT + ", brand_id")
    .eq("active", true)
    .eq("category_id", source.category_id)
    .gt("stock", 0)
    .neq("id", source.id)
    .gte("price_client", Math.max(1, source.price_client * 0.4))
    .lte("price_client", source.price_client * 2.5 + 50)
    .limit(40);
  if (error) assertRemoteOk(error);
  const rows = (data ?? []) as unknown as Array<
    CandidateRow & { brand_id: string }
  >;
  const sourceBrand = (source as CandidateRow & { brand_id?: string }).brand_id;
  const sorted = rows
    .map((row) => ({
      row,
      sameBrand: sourceBrand && row.brand_id === sourceBrand ? 0 : 1,
      priceDiff: Math.abs(row.price_client - source.price_client),
    }))
    .sort((a, b) => a.sameBrand - b.sameBrand || a.priceDiff - b.priceDiff)
    .slice(0, 3);
  const hydrated = await getStorefrontProductsInOrder(
    sorted.map((s) => s.row.id),
  );
  return toBuildSystemProducts(hydrated, locale);
}

export async function searchBuildSystemProducts(
  rawQuery: string,
  locale: Locale,
  scope: BuildSystemScope,
): Promise<BuildSystemSearchResult> {
  const query = rawQuery.trim().slice(0, 80);
  const empty: BuildSystemSearchResult = {
    exact: null,
    matches: [],
    similars: [],
  };
  if (query.length < 2) return empty;
  const categories = SCOPE_CATEGORIES[scope];
  const supabase = await getCatalogSupabase();
  const normalizedQuery = normalizeReference(query);
  const phrase = normalizeText(query);
  const tokens = phrase.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
  const longestToken =
    query
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)[0] ?? query;

  const byId = new Map<string, CandidateRow>();
  const addRows = (rows: unknown[] | null) => {
    for (const row of rows ?? []) {
      const r = row as CandidateRow;
      if (r?.id && !byId.has(r.id)) byId.set(r.id, r);
    }
  };

  // 1) Por SKU (la vía principal: el cliente escribe la referencia).
  {
    const { data, error } = await supabase
      .from("products")
      .select(CANDIDATE_SELECT + ", brand_id")
      .eq("active", true)
      .in("category_id", categories)
      .ilike("sku", `%${longestToken.replace(/[%_]/g, "")}%`)
      .limit(80);
    if (error) assertRemoteOk(error);
    addRows(data as unknown[] | null);
  }
  // 2) Por el texto de búsqueda materializado (frase y, si no, tokens).
  if (byId.size === 0 && phrase.length >= 3) {
    const { data, error } = await supabase
      .from("products")
      .select(CANDIDATE_SELECT + ", brand_id")
      .eq("active", true)
      .in("category_id", categories)
      .or(`search_text_es.ilike.%${phrase}%,search_text_en.ilike.%${phrase}%`)
      .limit(80);
    if (error) assertRemoteOk(error);
    addRows(data as unknown[] | null);
  }
  if (byId.size === 0 && tokens.length >= 2) {
    let builder = supabase
      .from("products")
      .select(CANDIDATE_SELECT + ", brand_id")
      .eq("active", true)
      .in("category_id", categories);
    for (const token of tokens.slice(0, 4)) {
      builder = builder.ilike("search_text_es", `%${token}%`);
    }
    const { data, error } = await builder.limit(80);
    if (error) assertRemoteOk(error);
    addRows(data as unknown[] | null);
  }

  const candidates = [...byId.values()];
  const scored = candidates
    .map((row) => ({
      row,
      score: scoreCandidate(row, query, normalizedQuery, phrase),
    }))
    .sort((a, b) => b.score - a.score || b.row.price_client - a.row.price_client);

  const exactRow = scored.find((s) => s.score >= 1000)?.row ?? null;
  const topRows = scored.slice(0, 12).map((s) => s.row);
  const hydrated = await getStorefrontProductsInOrder(topRows.map((r) => r.id));
  const products = await toBuildSystemProducts(hydrated, locale);
  const byProductId = new Map(products.map((p) => [p.id, p]));
  const ordered = topRows
    .map((r) => byProductId.get(r.id))
    .filter((p): p is BuildSystemProduct => Boolean(p));

  const exact = exactRow ? (byProductId.get(exactRow.id) ?? null) : null;
  const matches = ordered.filter((p) => p.id !== exact?.id);

  let similars: BuildSystemProduct[] = [];
  if (exact && exact.stock <= 0 && exactRow) {
    similars = await findSimilars(
      exactRow as CandidateRow & { brand_id?: string },
      locale,
    );
  } else if (!exact && ordered.length === 0 && normalizedQuery.length >= 6) {
    // Referencia completa que no existe en el catálogo: similares
    // por prefijo de modelo (misma familia de modelo del fabricante).
    const { data, error } = await supabase
      .from("products")
      .select(CANDIDATE_SELECT + ", brand_id")
      .eq("active", true)
      .in("category_id", categories)
      .ilike("sku", `%${longestToken.slice(0, 5)}%`)
      .limit(120);
    if (error) assertRemoteOk(error);
    const prefixRows = ((data ?? []) as unknown as Array<
      CandidateRow & { brand_id: string }
    >)
      .filter((row) => {
        const skuNorm = normalizeReference(row.sku);
        let common = 0;
        while (
          common < Math.min(skuNorm.length, normalizedQuery.length) &&
          skuNorm[common] === normalizedQuery[common]
        ) {
          common++;
        }
        return common >= 6 && skuNorm !== normalizedQuery;
      })
      .sort((a, b) => {
        const commonOf = (sku: string) => {
          const n = normalizeReference(sku);
          let c = 0;
          while (c < Math.min(n.length, normalizedQuery.length) && n[c] === normalizedQuery[c]) c++;
          return c;
        };
        return commonOf(b.sku) - commonOf(a.sku);
      })
      .slice(0, 3);
    if (prefixRows.length > 0) {
      const hydratedSimilars = await getStorefrontProductsInOrder(
        prefixRows.map((r) => r.id),
      );
      similars = await toBuildSystemProducts(hydratedSimilars, locale);
    }
  }

  return { exact, matches, similars };
}

/* ------------------------- Navegación por categoría ------------------------- */

export type BuildSystemBrowseTab =
  | "grabadores"
  | "camaras"
  | "kits"
  | "discos"
  | "accesorios";

const BROWSE_CATEGORY: Record<BuildSystemBrowseTab, string> = {
  grabadores: CATEGORY.recorders,
  camaras: CATEGORY.cameras,
  kits: CATEGORY.kits,
  discos: CATEGORY.storage,
  accesorios: CATEGORY.accessories,
};

/**
 * Palabras de tipo para la pestaña «Cables, fuentes y accesorios»:
 * la categoría Accesorios mezcla repuestos de otras líneas y el
 * catálogo no usa subcategorías (subcategory_id va vacío), así que
 * la pestaña filtra por las palabras de tipo que los propios
 * nombres de producto del catálogo usan. Es un filtro de
 * presentación sobre datos reales, no una clasificación inventada.
 */
const ACCESSORY_TYPE_WORDS = [
  "cable",
  "fuente",
  "soporte",
  "conector",
  "balun",
  "adaptador",
  "caja de conexiones",
  "inyector",
  "power supply",
  "bracket",
  "junction",
];

export const BUILD_SYSTEM_PAGE_SIZE = 12;

export async function browseBuildSystemProducts(
  tab: BuildSystemBrowseTab,
  page: number,
  locale: Locale,
): Promise<{ products: BuildSystemProduct[]; total: number }> {
  const supabase = await getCatalogSupabase();
  const from = Math.max(0, page) * BUILD_SYSTEM_PAGE_SIZE;
  let builder = supabase
    .from("products")
    .select("id", { count: "exact" })
    .eq("active", true)
    .eq("category_id", BROWSE_CATEGORY[tab]);
  if (tab === "accesorios") {
    const orFilter = ACCESSORY_TYPE_WORDS.map(
      (word) => `name.ilike.%${word}%`,
    ).join(",");
    builder = builder.or(orFilter);
  }
  const { data, error, count } = await builder
    .order("stock", { ascending: false })
    .order("price_client", { ascending: false })
    .range(from, from + BUILD_SYSTEM_PAGE_SIZE - 1);
  if (error) assertRemoteOk(error);
  const ids = (data ?? []).map((row) => String((row as { id: string }).id));
  const hydrated = await getStorefrontProductsInOrder(ids);
  return {
    products: await toBuildSystemProducts(hydrated, locale),
    total: count ?? ids.length,
  };
}

/**
 * Productos visibles de UNA sección del formulario «Ya sé lo que
 * necesito» (rediseño de Jose, 2026-12-18: cada sección muestra sus
 * productos para escoger, con su buscador por referencia al lado;
 * nada de pasos que sean solo un buscador vacío). Son los productos
 * reales del ámbito de la sección, filtrados por la MISMA regla que
 * filtra su buscador (`filterProductsForStep`: familia y, en alarma
 * y acceso, componente), ordenados con stock primero y precio
 * descendente, paginados de 12 en 12. El filtro corre sobre las
 * filas ligeras (nombre, referencia, categoría) y solo se hidratan
 * los productos de la página que se sirve.
 */
export const SELF_BUILD_BROWSE_PAGE_SIZE = 12;

const SELF_BUILD_BROWSE_CANDIDATE_LIMIT = 1200;

export async function browseSelfBuildStepProducts(
  step: SelfBuildPickStepId,
  page: number,
  locale: Locale,
): Promise<{ products: BuildSystemProduct[]; total: number }> {
  const config = SELF_BUILD_STEP_SEARCH[step];
  const categories = SCOPE_CATEGORIES[config.scope];
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select(CANDIDATE_SELECT)
    .eq("active", true)
    .in("category_id", categories)
    .order("stock", { ascending: false })
    .order("price_client", { ascending: false })
    .limit(SELF_BUILD_BROWSE_CANDIDATE_LIMIT);
  if (error) assertRemoteOk(error);
  const rows = ((data ?? []) as unknown as CandidateRow[]).map((row) => ({
    ...row,
    family: FAMILY_BY_CATEGORY[row.category_id ?? ""] ?? "accesorios",
  }));
  const filtered = filterProductsForStep(rows, step);
  const total = filtered.length;
  const from = Math.max(0, page) * SELF_BUILD_BROWSE_PAGE_SIZE;
  const pageRows = filtered.slice(from, from + SELF_BUILD_BROWSE_PAGE_SIZE);
  const hydrated = await getStorefrontProductsInOrder(
    pageRows.map((r) => r.id),
  );
  return {
    products: await toBuildSystemProducts(hydrated, locale),
    total,
  };
}

/** Precios y stock ACTUALES de una lista ya armada (al cotizar o comprar). */
export async function refreshBuildSystemProducts(
  ids: string[],
  locale: Locale,
): Promise<BuildSystemProduct[]> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 40);
  if (unique.length === 0) return [];
  const hydrated = await getStorefrontProductsInOrder(unique);
  return toBuildSystemProducts(hydrated, locale);
}
