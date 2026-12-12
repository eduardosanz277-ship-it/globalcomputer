import { assertRemoteOk, failOnNetworkError } from "@/lib/errors/rsc-network-error";
import { attachJudgemeSummaries } from "@/lib/judgeme/judgeme.server";
import { getCatalogSupabase, withCatalogCache } from "@/lib/supabaseCatalogClient";
import { slugify } from "@/lib/slugify";
import {
  resolveStorefrontUnitPrice,
  type StorefrontPriceTier,
} from "@/lib/storefront-pricing";
import { listProductVariantsByProductIds } from "@/modules/catalog/storefront-product-variants.service";
import {
  storefrontPrimaryImageUrl,
  type StorefrontProduct,
} from "@/modules/catalog/storefront-product.shared";

type RelationRecord = {
  name?: unknown;
  slug?: unknown;
};

function relationSlug(
  rel: RelationRecord | RelationRecord[] | null | undefined,
  fallbackName: string,
): string {
  const row = Array.isArray(rel) ? rel[0] : rel;
  if (row && typeof row === "object") {
    const slugValue = row.slug;
    if (typeof slugValue === "string" && slugValue.trim() !== "") {
      return slugValue;
    }
    const nameValue = row.name;
    if (typeof nameValue === "string" && nameValue.trim() !== "") {
      return slugify(nameValue);
    }
  }
  return slugify(fallbackName);
}

/** Select de producto para tienda (reutilizable en otros módulos del catálogo). */
export const STOREFRONT_PRODUCT_SELECT = `
  id,
  sku,
  name,
  name_en,
  slug,
  created_at,
  updated_at,
  price_client,
  price_business,
  stock,
  discount_business_pct,
  discount_client_pct,
  shipping_type,
  shipping_surcharge_per_unit,
  brand_id,
  brand_type_id,
  category_id,
  subcategory_id,
  brands ( name, name_en, slug ),
  categories ( id, name, name_en ),
  subcategories ( category_id, categories ( id, name, name_en ) ),
  brand_types ( name, name_en, slug ),
  product_characteristic_values (
    id,
    characteristic_specific_id,
    value,
    product_characteristics_specific (
      id,
      name,
      name_en,
      general_id,
      product_characteristics_general ( id, name, name_en )
    )
  ),
  product_images ( id, url, is_primary, sort_order )
`;

const PRODUCT_SELECT = STOREFRONT_PRODUCT_SELECT;

export type { StorefrontProduct } from "@/modules/catalog/storefront-product.shared";
export { storefrontPrimaryImageUrl } from "@/modules/catalog/storefront-product.shared";

function mapProductImages(
  raw: StorefrontProduct["product_images"] | null | undefined,
): StorefrontProduct["product_images"] {
  if (!raw || !Array.isArray(raw)) return [];
  return raw;
}

function brandNamesFromProductRow(row: Record<string, unknown>): {
  name: string;
  nameEn: string | null;
} {
  const b = row.brands;
  const pick = (obj: { name?: unknown; name_en?: unknown } | null) => {
    if (!obj) return { name: "—", nameEn: null as string | null };
    const n = obj.name;
    const name =
      n != null && String(n).trim() !== "" ? String(n) : "—";
    const enRaw = obj.name_en;
    const nameEn =
      enRaw != null && String(enRaw).trim() !== ""
        ? String(enRaw)
        : null;
    return { name, nameEn };
  };
  if (b && typeof b === "object" && !Array.isArray(b) && "name" in b) {
    return pick(b as { name?: unknown; name_en?: unknown });
  }
  if (Array.isArray(b) && b[0] && typeof b[0] === "object" && "name" in b[0]) {
    return pick(b[0] as { name?: unknown; name_en?: unknown });
  }
  return { name: "—", nameEn: null };
}

function brandTypeNameFromProductRow(row: Record<string, unknown>): string {
  const t = row.brand_types;
  if (t && typeof t === "object" && !Array.isArray(t) && "name" in t) {
    const n = (t as { name?: unknown }).name;
    return n != null && String(n).trim() !== "" ? String(n) : "—";
  }
  if (Array.isArray(t) && t[0] && typeof t[0] === "object" && "name" in t[0]) {
    const n = (t[0] as { name?: unknown }).name;
    return n != null && String(n).trim() !== "" ? String(n) : "—";
  }
  return "—";
}

function categoryNameFromRelation(rel: unknown): {
  name: string | null;
  nameEn: string | null;
} {
  if (!rel || typeof rel !== "object") return { name: null, nameEn: null };
  if (!Array.isArray(rel) && "name" in rel) {
    const n = (rel as { name?: unknown; name_en?: unknown }).name;
    const en = (rel as { name_en?: unknown }).name_en;
    const name =
      n != null && String(n).trim() !== "" ? String(n) : null;
    const nameEn =
      en != null && String(en).trim() !== "" ? String(en) : null;
    return { name, nameEn };
  }
  if (Array.isArray(rel) && rel[0] && typeof rel[0] === "object" && "name" in rel[0]) {
    const n = (rel[0] as { name?: unknown; name_en?: unknown }).name;
    const en = (rel[0] as { name_en?: unknown }).name_en;
    const name =
      n != null && String(n).trim() !== "" ? String(n) : null;
    const nameEn =
      en != null && String(en).trim() !== "" ? String(en) : null;
    return { name, nameEn };
  }
  return { name: null, nameEn: null };
}

/** Categoría de listado: `category_id` directo o padre de `subcategory_id`. */
function effectiveCatalogCategory(
  row: Record<string, unknown>,
): {
  id: string | null;
  name: string | null;
  name_en: string | null;
} {
  const rawDirect = row.category_id;
  const hasDirect =
    rawDirect != null &&
    String(rawDirect).trim() !== "" &&
    String(rawDirect) !== "null";

  if (hasDirect) {
    const id = String(rawDirect);
    const { name, nameEn } = categoryNameFromRelation(row.categories);
    return { id, name: name ?? null, name_en: nameEn };
  }

  const sub = row.subcategories;
  let subObj: { category_id?: unknown; categories?: unknown } | null = null;
  if (sub && typeof sub === "object") {
    if (Array.isArray(sub) && sub[0] && typeof sub[0] === "object") {
      subObj = sub[0] as { category_id?: unknown; categories?: unknown };
    } else if (!Array.isArray(sub)) {
      subObj = sub as { category_id?: unknown; categories?: unknown };
    }
  }
  if (
    subObj?.category_id != null &&
    String(subObj.category_id).trim() !== "" &&
    String(subObj.category_id) !== "null"
  ) {
    const id = String(subObj.category_id);
    const { name, nameEn } = categoryNameFromRelation(subObj.categories);
    return { id, name: name ?? null, name_en: nameEn };
  }

  return { id: null, name: null, name_en: null };
}

function normalizeCharacteristicsSpecific(raw: unknown): {
  id?: unknown;
  name?: unknown;
  name_en?: unknown;
  general_id?: unknown;
  product_characteristics_general?: unknown;
} | null {
  if (!raw || typeof raw !== "object") return null;
  if (Array.isArray(raw)) {
    const first = raw[0];
    if (!first || typeof first !== "object") return null;
    return first as {
      id?: unknown;
      name?: unknown;
      name_en?: unknown;
      general_id?: unknown;
      product_characteristics_general?: unknown;
    };
  }
  return raw as {
    id?: unknown;
    name?: unknown;
    name_en?: unknown;
    general_id?: unknown;
    product_characteristics_general?: unknown;
  };
}

function parseProductCharacteristicsFromRow(row: Record<string, unknown>): {
  characteristic_specifics: {
    id: string;
    name: string;
    name_en: string | null;
    general_id: string;
    general_name: string;
    general_name_en: string | null;
    value: string | null;
  }[];
} {
  const raw = row.product_characteristic_values;
  const byGeneral = new Map<string, { name: string; name_en: string | null }>();
  const bySpecific = new Map<
    string,
    {
      id: string;
      name: string;
      name_en: string | null;
      general_id: string;
      general_name: string;
      general_name_en: string | null;
      value: string | null;
    }
  >();

  if (!raw || !Array.isArray(raw)) {
    return { characteristic_specifics: [] };
  }

  for (const cv of raw) {
    if (!cv || typeof cv !== "object") continue;
    const spec = normalizeCharacteristicsSpecific(
      (cv as { product_characteristics_specific?: unknown })
        .product_characteristics_specific,
    );
    if (!spec) continue;

    const specIdRaw =
      (cv as { characteristic_specific_id?: unknown })
        .characteristic_specific_id ?? spec.id;
    if (specIdRaw == null || String(specIdRaw).trim() === "") continue;
    const specId = String(specIdRaw);

    const specNameRaw = spec.name;
    const specName =
      specNameRaw != null && String(specNameRaw).trim() !== ""
        ? String(specNameRaw)
        : "—";
    const specNameEnRaw = spec.name_en;
    const specNameEn =
      specNameEnRaw != null && String(specNameEnRaw).trim() !== ""
        ? String(specNameEnRaw)
        : null;

    const genRel = spec.product_characteristics_general;
    let genId: string | null = null;
    let genName: string | null = null;
    let genNameEn: string | null = null;
    if (genRel && typeof genRel === "object" && !Array.isArray(genRel)) {
      const gid = (genRel as { id?: unknown }).id;
      const gn = (genRel as { name?: unknown }).name;
      const gnEn = (genRel as { name_en?: unknown }).name_en;
      if (gid != null && String(gid).trim() !== "") {
        genId = String(gid);
        genName =
          gn != null && String(gn).trim() !== "" ? String(gn) : "—";
        genNameEn =
          gnEn != null && String(gnEn).trim() !== "" ? String(gnEn) : null;
      }
    }
    if (
      !genId &&
      spec.general_id != null &&
      String(spec.general_id).trim() !== ""
    ) {
      genId = String(spec.general_id);
      const catGen = categoryNameFromRelation(genRel);
      genName = catGen.name ?? "—";
      genNameEn = catGen.nameEn;
    }
    if (!genId) continue;

    if (!byGeneral.has(genId)) {
      byGeneral.set(genId, {
        name: genName ?? "—",
        name_en: genNameEn,
      });
    }
    const cached = byGeneral.get(genId)!;
    const gName = genName ?? cached.name ?? "—";
    const gNameEn =
      genName != null && genName !== ""
        ? genNameEn
        : cached.name_en;
    if (!bySpecific.has(specId)) {
      bySpecific.set(specId, {
        id: specId,
        name: specName,
        name_en: specNameEn,
        general_id: genId,
        general_name: gName,
        general_name_en: gNameEn,
          value:
            (cv as { value?: unknown }).value != null &&
            String((cv as { value?: unknown }).value).trim() !== ""
              ? String((cv as { value?: unknown }).value)
              : null,
      });
    }
  }

  return {
    characteristic_specifics: Array.from(bySpecific.values()),
  };
}

export function mapStorefrontProductRow(
  row: Record<string, unknown>,
): StorefrontProduct {
  const chars = parseProductCharacteristicsFromRow(row);
  const brand = brandNamesFromProductRow(row);
  const brandTypeName = brandTypeNameFromProductRow(row);
  const brandSlug = relationSlug(
    row.brands as RelationRecord | RelationRecord[] | null | undefined,
    brand.name,
  );
  const brandTypeSlug = relationSlug(
    row.brand_types as RelationRecord | RelationRecord[] | null | undefined,
    brandTypeName !== "—" ? brandTypeName : brand.name,
  );
  const productSlug =
    typeof row.slug === "string" && row.slug.trim() !== ""
      ? row.slug
      : slugify(String(row.name ?? ""));
  const nameEnRaw = row.name_en;
  const name_en =
    nameEnRaw != null && String(nameEnRaw).trim() !== ""
      ? String(nameEnRaw)
      : null;
  return {
    id: String(row.id),
    sku: String(row.sku ?? ""),
    name: String(row.name),
    name_en,
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
    price_client: Number(row.price_client ?? 0),
    price_business: Number(row.price_business ?? 0),
    stock: Number(row.stock ?? 0),
    discount_business_pct: Number(row.discount_business_pct ?? 0),
    discount_client_pct: Number(row.discount_client_pct ?? 0),
    shipping_type:
      row.shipping_type === "non_standard" ? "non_standard" : "standard",
    shipping_surcharge_per_unit: Number(row.shipping_surcharge_per_unit ?? 0),
    brand_id: String(row.brand_id),
    brand_type_id:
      row.brand_type_id != null ? String(row.brand_type_id) : null,
    brand_name: brand.name,
    brand_name_en: brand.nameEn,
    brand_slug: brandSlug,
    brand_type_slug: row.brand_type_id != null ? brandTypeSlug : null,
    slug: productSlug,
    ...(() => {
      const cat = effectiveCatalogCategory(row);
      return {
        category_id: cat.id,
        category_name: cat.name,
        category_name_en: cat.name_en,
      };
    })(),
    characteristic_specifics: chars.characteristic_specifics,
    product_images: mapProductImages(
      row.product_images as StorefrontProduct["product_images"],
    ),
  };
}

function looksLikeMissingColumnError(error: { message?: string } | null): boolean {
  const m = error?.message ?? "";
  return (
    m.includes("column") ||
    m.includes("schema cache") ||
    m.includes("Could not find") ||
    m.includes("does not exist")
  );
}

function mapNameEnFromRow(row: Record<string, unknown>): string | null {
  const raw = row.name_en;
  if (raw == null || String(raw).trim() === "") return null;
  return String(raw);
}

export type StorefrontBrandRow = {
  id: string;
  name: string;
  nameEn: string | null;
  slug: string;
};

export type StorefrontBrandTypeRow = {
  id: string;
  name: string;
  nameEn: string | null;
  brand_id: string;
  slug: string;
};

export async function getBrandById(
  brandId: string,
): Promise<StorefrontBrandRow | null> {
  const supabase = await getCatalogSupabase();
  let { data, error } = await supabase
    .from("brands")
    .select("id, name, name_en, slug, active")
    .eq("id", brandId)
    .maybeSingle();

  if (error && looksLikeMissingColumnError(error)) {
    const r = await supabase
      .from("brands")
      .select("id, name, slug, active")
      .eq("id", brandId)
      .maybeSingle();
    data = r.data as typeof data;
    error = r.error;
  }

  if (error && looksLikeMissingColumnError(error)) {
    const r2 = await supabase
      .from("brands")
      .select("id, name")
      .eq("id", brandId)
      .maybeSingle();
    data = r2.data as typeof data;
    error = r2.error;
  }

  if (error) {
    failOnNetworkError(error);
    console.warn("[storefront] getBrandById", brandId, error.message);
    return null;
  }
  if (!data) return null;
  if ("active" in data && data.active === false) return null;
  const row = data as Record<string, unknown>;
  return {
    id: row.id as string,
    name: row.name as string,
    nameEn: mapNameEnFromRow(row),
    slug: (row.slug as string | null | undefined) ?? slugify(String(row.name)),
  };
}

export async function getBrandBySlug(
  slug: string,
): Promise<StorefrontBrandRow | null> {
  const normalizedSlug = slugify(slug);
  const supabase = await getCatalogSupabase();
  let { data, error } = await supabase
    .from("brands")
    .select("id, name, name_en, slug, active")
    .eq("slug", normalizedSlug)
    .maybeSingle();

  if (error && looksLikeMissingColumnError(error)) {
    const r = await supabase
      .from("brands")
      .select("id, name, slug, active")
      .eq("slug", normalizedSlug)
      .maybeSingle();
    data = r.data as typeof data;
    error = r.error;
  }

  if (error) {
    failOnNetworkError(error);
    console.warn("[storefront] getBrandBySlug", slug, error.message);
    return null;
  }
  if (!data) return null;
  if ("active" in data && data.active === false) return null;
  const row = data as Record<string, unknown>;
  return {
    id: row.id as string,
    name: row.name as string,
    nameEn: mapNameEnFromRow(row),
    slug: (row.slug as string | null | undefined) ?? slugify(String(row.name)),
  };
}

/**
 * Tipo de marca por id (fuente de verdad del `brand_id`).
 * Evita 404 cuando la URL tiene el primer UUID mal pero el segundo (tipo) es válido.
 */
export async function getBrandTypeById(
  brandTypeId: string,
): Promise<StorefrontBrandTypeRow | null> {
  const supabase = await getCatalogSupabase();
  let { data, error } = await supabase
    .from("brand_types")
    .select("id, name, name_en, brand_id, slug, active")
    .eq("id", brandTypeId)
    .maybeSingle();

  if (error && looksLikeMissingColumnError(error)) {
    const r = await supabase
      .from("brand_types")
      .select("id, name, brand_id, slug, active")
      .eq("id", brandTypeId)
      .maybeSingle();
    data = r.data as typeof data;
    error = r.error;
  }

  if (error && looksLikeMissingColumnError(error)) {
    const r2 = await supabase
      .from("brand_types")
      .select("id, name, brand_id, slug")
      .eq("id", brandTypeId)
      .maybeSingle();
    data = r2.data as typeof data;
    error = r2.error;
  }

  if (error) {
    failOnNetworkError(error);
    console.warn("[storefront] getBrandTypeById", brandTypeId, error.message);
    return null;
  }
  if (!data) return null;
  if ("active" in data && data.active === false) return null;
  const row = data as Record<string, unknown>;
  return {
    id: row.id as string,
    name: row.name as string,
    nameEn: mapNameEnFromRow(row),
    brand_id: row.brand_id as string,
    slug: (row.slug as string | null | undefined) ?? slugify(String(row.name)),
  };
}

export async function getBrandTypeBySlug(
  brandId: string,
  slug: string,
): Promise<StorefrontBrandTypeRow | null> {
  const normalizedSlug = slugify(slug);
  const supabase = await getCatalogSupabase();
  let { data, error } = await supabase
    .from("brand_types")
    .select("id, name, name_en, brand_id, slug, active")
    .eq("brand_id", brandId)
    .eq("slug", normalizedSlug)
    .maybeSingle();

  if (error && looksLikeMissingColumnError(error)) {
    const r = await supabase
      .from("brand_types")
      .select("id, name, brand_id, slug, active")
      .eq("brand_id", brandId)
      .eq("slug", normalizedSlug)
      .maybeSingle();
    data = r.data as typeof data;
    error = r.error;
  }

  if (error) {
    failOnNetworkError(error);
    console.warn(
      "[storefront] getBrandTypeBySlug",
      brandId,
      slug,
      error.message,
    );
    return null;
  }
  if (!data) return null;
  if ("active" in data && data.active === false) return null;
  const row = data as Record<string, unknown>;
  return {
    id: row.id as string,
    name: row.name as string,
    nameEn: mapNameEnFromRow(row),
    brand_id: row.brand_id as string,
    slug: (row.slug as string | null | undefined) ?? slugify(String(row.name)),
  };
}

export async function listBrandTypesForBrand(
  brandId: string,
): Promise<{ id: string; name: string; nameEn: string | null; slug: string }[]> {
  const supabase = await getCatalogSupabase();
  let { data, error } = await supabase
    .from("brand_types")
    .select("id, name, name_en, slug, active")
    .eq("brand_id", brandId)
    .order("name");

  if (error && looksLikeMissingColumnError(error)) {
    const r = await supabase
      .from("brand_types")
      .select("id, name, slug, active")
      .eq("brand_id", brandId)
      .order("name");
    data = r.data as typeof data;
    error = r.error;
  }

  if (error && looksLikeMissingColumnError(error)) {
    const r2 = await supabase
      .from("brand_types")
      .select("id, name")
      .eq("brand_id", brandId)
      .order("name");
    data = r2.data as typeof data;
    error = r2.error;
  }

  if (error) {
    console.warn("[storefront] listBrandTypesForBrand", brandId, error.message);
    return [];
  }
  if (!data) return [];
  return data
    .filter((r) => !("active" in r) || r.active !== false)
    .map((r) => {
      const row = r as Record<string, unknown>;
      return {
        id: row.id as string,
        name: row.name as string,
        nameEn: mapNameEnFromRow(row),
        slug:
          typeof row.slug === "string" && row.slug.trim() !== ""
            ? row.slug
            : slugify(String(row.name)),
      };
    });
}

/**
 * Productos activos marcados como destacados (`featured`), para bloques como el home.
 * Orden: actualización reciente primero.
 */
const listFeaturedStorefrontProductsCached = withCatalogCache(
  "storefront-featured-products",
  async (limit: number): Promise<StorefrontProduct[]> => {
    const cap = Math.min(Math.max(1, Math.floor(limit)), 8);
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(PRODUCT_SELECT)
      .eq("active", true)
      .eq("featured", true)
      .order("updated_at", { ascending: false })
      .limit(cap);

    if (error) assertRemoteOk(error);
    if (!data) return [];
    return data.map((row) => mapStorefrontProductRow(row as Record<string, unknown>));
  },
);

/** Destacados con el resumen de reseñas de Judge.me adjuntado (tarjetas). */
export async function listFeaturedStorefrontProducts(
  limit: number,
): Promise<StorefrontProduct[]> {
  const rows = await listFeaturedStorefrontProductsCached(limit);
  return attachJudgemeSummaries(rows);
}

/**
 * Primeros productos activos con descuento de cliente o empresa (bloque Ofertas del home).
 * Orden: nombre, igual que el catálogo general.
 */
const listOfferStorefrontProductsCached = withCatalogCache(
  "storefront-offer-products",
  async (limit: number): Promise<StorefrontProduct[]> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(PRODUCT_SELECT)
      .eq("active", true)
      .or("discount_client_pct.gt.0,discount_business_pct.gt.0")
      .order("name")
      .limit(Math.max(1, Math.floor(limit)));

    if (error) assertRemoteOk(error);
    if (!data) return [];
    return data.map((row) => mapStorefrontProductRow(row as Record<string, unknown>));
  },
);

/** Ofertas con el resumen de reseñas de Judge.me adjuntado (tarjetas). */
export async function listOfferStorefrontProducts(
  limit: number,
): Promise<StorefrontProduct[]> {
  const rows = await listOfferStorefrontProductsCached(limit);
  return attachJudgemeSummaries(rows);
}

/**
 * Producto principal que representa a su marca en el bloque de marcas del
 * home, por id de marca. El RPC devuelve la imagen del último producto por
 * nombre, que en estas marcas caía en un accesorio o una pieza (el soporte
 * Holder de Ajax, la placa del detector de lazo de DoorKing, el soporte de
 * lector de ZKTeco). Si el producto elegido deja de estar activo o pierde
 * su imagen, la marca vuelve sola al valor del RPC.
 */
const BRAND_SHOWCASE_PRODUCT_BY_BRAND_ID: Record<string, string> = {
  // Ajax Sys → Hub 2 Plus negro, su panel principal.
  "95ca2521-cead-45c0-b0a0-a1106a257312": "44525.40.BL3",
  // DoorKing → operador de portón corredizo 9150.
  "03e18849-14ee-409a-b438-17ac84e972dd": "9150-380",
  // ZKTeco → terminal biométrico F22-ID.
  "ed26adf6-8d6b-4438-a928-3433a83c707a": "F22-ID",
};

/**
 * Marcas con productos activos y la imagen de su último producto por nombre
 * (bloque de marcas del home), sin cargar el catálogo completo. Las marcas
 * con producto representante definido arriba usan la imagen principal de
 * ese producto en vez de la del RPC.
 */
export const listStorefrontBrandShowcase = withCatalogCache(
  "storefront-brand-showcase",
  async (): Promise<{ brandId: string; imageUrl: string | null }[]> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase.rpc("storefront_brand_showcase");
    if (error) assertRemoteOk(error);
    const rows = ((data ?? []) as { brand_id: string; image_url: string | null }[]).map(
      (row) => ({ brandId: String(row.brand_id), imageUrl: row.image_url ?? null }),
    );

    const overrideSkus = Object.values(BRAND_SHOWCASE_PRODUCT_BY_BRAND_ID);
    if (overrideSkus.length > 0) {
      const { data: products, error: productsError } = await supabase
        .from("products")
        .select("id, sku, brand_id")
        .in("sku", overrideSkus)
        .eq("active", true);
      if (productsError) assertRemoteOk(productsError);
      const productByBrandId = new Map<string, string>();
      for (const product of (products ?? []) as {
        id: string;
        sku: string;
        brand_id: string;
      }[]) {
        if (BRAND_SHOWCASE_PRODUCT_BY_BRAND_ID[String(product.brand_id)] === product.sku) {
          productByBrandId.set(String(product.brand_id), String(product.id));
        }
      }
      const productIds = [...productByBrandId.values()];
      if (productIds.length > 0) {
        const { data: images, error: imagesError } = await supabase
          .from("product_images")
          .select("product_id, url")
          .in("product_id", productIds)
          .order("is_primary", { ascending: false })
          .order("sort_order", { ascending: true })
          .order("id", { ascending: true });
        if (imagesError) assertRemoteOk(imagesError);
        const imageByProductId = new Map<string, string>();
        for (const image of (images ?? []) as { product_id: string; url: string }[]) {
          const productId = String(image.product_id);
          if (!imageByProductId.has(productId) && image.url) {
            imageByProductId.set(productId, String(image.url));
          }
        }
        for (const row of rows) {
          const productId = productByBrandId.get(row.brandId);
          const imageUrl = productId ? imageByProductId.get(productId) : undefined;
          if (imageUrl) row.imageUrl = imageUrl;
        }
      }
    }
    return rows;
  },
);

/** Producto del comparador: datos públicos + ficha, precio ya resuelto. */
export type StorefrontCompareProduct = {
  id: string;
  slug: string;
  name: string;
  name_en: string | null;
  brand_name: string | null;
  brand_name_en: string | null;
  sku: string | null;
  image_url: string | null;
  stock: number;
  /** Precio unitario resuelto para el nivel del visitante (nunca ambos). */
  unit_price: number;
  specifications: string | null;
  specifications_en: string | null;
};

/**
 * Productos para la vista de comparación (mejora 2026-12-12), en el
 * orden en que el cliente los marcó. El precio sale YA resuelto según
 * el nivel del visitante: el DTO no lleva el precio del otro nivel, así
 * la comparación nunca expone precios de compañía a quien no le toca.
 * La ficha sale de las columnas de especificaciones; en productos
 * antiguos sin columna cargada se aprovecha la tabla que ya vive dentro
 * de la descripción, si la hay.
 */
export async function getStorefrontCompareProducts(
  ids: string[],
  priceTier: StorefrontPriceTier,
): Promise<StorefrontCompareProduct[]> {
  const products = await getStorefrontProductsByIds(ids);
  if (products.length === 0) return [];
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select("id, specifications, specifications_en, description, description_en")
    .in(
      "id",
      products.map((p) => p.id),
    );
  if (error) assertRemoteOk(error);
  const extraById = new Map<
    string,
    {
      specifications: string | null;
      specifications_en: string | null;
      description: string | null;
      description_en: string | null;
    }
  >();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    extraById.set(String(row.id), {
      specifications: (row.specifications as string | null) ?? null,
      specifications_en: (row.specifications_en as string | null) ?? null,
      description: (row.description as string | null) ?? null,
      description_en: (row.description_en as string | null) ?? null,
    });
  }
  const specsOrEmbedded = (
    specs: string | null,
    description: string | null,
  ): string | null => {
    if (specs && specs.trim() !== "") return specs;
    if (description && /<table[\s>]/i.test(description)) return description;
    return null;
  };
  const byId = new Map(products.map((p) => [p.id, p]));
  const ordered: StorefrontCompareProduct[] = [];
  for (const id of ids) {
    const p = byId.get(id);
    if (!p) continue;
    const extra = extraById.get(id);
    ordered.push({
      id: p.id,
      slug: p.slug,
      name: p.name,
      name_en: p.name_en ?? null,
      brand_name: p.brand_name ?? null,
      brand_name_en: p.brand_name_en ?? null,
      sku: p.sku ?? null,
      image_url: storefrontPrimaryImageUrl(p),
      stock: p.stock,
      unit_price: resolveStorefrontUnitPrice(p, priceTier),
      specifications: extra
        ? specsOrEmbedded(extra.specifications, extra.description)
        : null,
      specifications_en: extra
        ? specsOrEmbedded(extra.specifications_en, extra.description_en)
        : null,
    });
  }
  return ordered;
}

/** Productos de vitrina por ids (p. ej. carrito). Omite ids inexistentes o inactivos. */
export async function getStorefrontProductsByIds(
  ids: string[],
): Promise<StorefrontProduct[]> {
  const unique = [...new Set(ids.filter((id) => id && id.trim() !== ""))];
  if (unique.length === 0) return [];
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .in("id", unique)
    .eq("active", true);

  if (error) {
    assertRemoteOk(error);
  }
  if (!data) return [];
  const products = data.map((row) =>
    mapStorefrontProductRow(row as Record<string, unknown>),
  );
  // Variantes comprables para precio y configuración en el carrito; si la
  // tabla aún no existe, el servicio devuelve vacío y todo sigue simple.
  const variantsByProduct = await listProductVariantsByProductIds(
    products.map((p) => p.id),
  );
  for (const product of products) {
    const variants = variantsByProduct.get(product.id);
    if (variants?.length) product.variants = variants;
  }
  return products;
}
