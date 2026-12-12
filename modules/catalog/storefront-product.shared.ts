/**
 * Modelo y utilidades puras del producto en vitrina (sin Supabase).
 * Importable desde Client Components.
 */
import type { JudgemeSummary } from "@/lib/judgeme/types";

/** Días desde `created_at` para mostrar badge "Nuevo" en tarjetas. */
export const STOREFRONT_PRODUCT_NEW_DAYS = 5;

/**
 * Variante comprable de un producto configurable (kits con opciones).
 * Una fila de `product_variants` por combinación de opciones; su SKU es el
 * que el checkout resuelve contra Shopify. Si la tabla aún no existe en
 * Supabase, los servicios devuelven la lista vacía y el producto se comporta
 * como producto simple.
 */
export type StorefrontProductVariant = {
  id: string;
  sku: string;
  /**
   * Opciones de la variante con claves canónicas (ver
   * {@link STOREFRONT_VARIANT_OPTION_KEYS}); los valores se muestran tal cual,
   * salvo «No Hard Drive», que se localiza al renderizar.
   */
  option_values: Record<string, string>;
  price_client: number;
  price_business: number;
  stock: number;
  sort_order: number;
};

/** Claves canónicas de opción, en el orden en que se muestran en la ficha. */
export const STOREFRONT_VARIANT_OPTION_KEYS = [
  "cameras",
  "hardDrive",
  "cameraModel",
] as const;

export type StorefrontVariantOptionKey =
  (typeof STOREFRONT_VARIANT_OPTION_KEYS)[number];

/** Clave i18n de la etiqueta de cada opción (ficha y carrito). */
export function storefrontVariantOptionLabelKey(key: string): string | null {
  switch (key) {
    case "cameras":
      return "storefront.productDetail.variantCamerasLabel";
    case "hardDrive":
      return "storefront.productDetail.variantHardDriveLabel";
    case "cameraModel":
      return "storefront.productDetail.variantCameraModelLabel";
    default:
      return null;
  }
}

/** Valor de opción localizado: solo «No Hard Drive» tiene traducción. */
export function storefrontVariantOptionDisplayValue(
  key: string,
  value: string,
  noHardDriveLabel: string,
): string {
  if (key === "hardDrive" && value.trim().toLowerCase() === "no hard drive") {
    return noHardDriveLabel;
  }
  return value;
}

/** Orden de despliegue de las claves de opción presentes en una variante. */
export function storefrontVariantOptionKeysInOrder(
  optionValues: Record<string, string>,
): string[] {
  const present = Object.keys(optionValues);
  const known = STOREFRONT_VARIANT_OPTION_KEYS.filter((k) =>
    present.includes(k),
  ) as string[];
  const extra = present.filter(
    (k) => !(STOREFRONT_VARIANT_OPTION_KEYS as readonly string[]).includes(k),
  );
  return [...known, ...extra];
}

export function findStorefrontVariantBySku(
  variants: StorefrontProductVariant[] | null | undefined,
  sku: string | null | undefined,
): StorefrontProductVariant | null {
  const clean = sku?.trim();
  if (!clean || !variants?.length) return null;
  return variants.find((v) => v.sku === clean) ?? null;
}

export type StorefrontProduct = {
  id: string;
  sku: string;
  name: string;
  /** Nombre en inglés (cuando existe en BD). */
  name_en: string | null;
  created_at: string;
  updated_at: string;
  price_client: number;
  price_business: number;
  stock: number;
  discount_business_pct: number;
  discount_client_pct: number;
  shipping_type: "standard" | "non_standard";
  shipping_surcharge_per_unit: number;
  slug: string;
  brand_id: string;
  brand_type_id: string | null;
  brand_slug: string;
  brand_type_slug: string | null;
  brand_name: string;
  brand_name_en: string | null;
  /** Categoría efectiva en catálogo (directa o padre de la subcategoría); null si no está clasificado. */
  category_id: string | null;
  category_name: string | null;
  category_name_en: string | null;
  /**
   * Características específicas asignadas al producto (una entrada por específico),
   * con referencia a su categoría general para filtros agrupados.
   */
  characteristic_specifics: {
    id: string;
    name: string;
    name_en: string | null;
    general_id: string;
    general_name: string;
    general_name_en: string | null;
    value: string | null;
  }[];
  product_images: {
    id: string;
    url: string;
    is_primary: boolean;
    sort_order: number;
  }[];
  /**
   * Variantes comprables (solo se carga donde hace falta: ficha, carrito y
   * checkout). Ausente o vacío = producto simple.
   */
  variants?: StorefrontProductVariant[];
  /**
   * Resumen de reseñas de Judge.me (promedio + conteo), adjuntado por los
   * servicios de listado. Dato público (no es un precio): en el árbol
   * (pub) viaja tal cual. Ausente o con count 0 = la tarjeta no pinta
   * estrellas.
   */
  judgeme_summary?: JudgemeSummary | null;
};

/**
 * Cantidad de cámaras que representa la foto de un kit, leída del nombre
 * del archivo del montaje («…-camaras-8.png» o «…-real-8-camaras.png»).
 * Es la convención de nombres de los montajes por cantidad del catálogo.
 */
export function storefrontPhotoConfigCameras(
  url: string | null | undefined,
): number | null {
  if (!url) return null;
  const file = url.split("/").pop() ?? url;
  const a = /camaras-(\d+)/i.exec(file);
  if (a) return Number.parseInt(a[1], 10);
  const b = /-(\d+)-camaras/i.exec(file);
  if (b) return Number.parseInt(b[1], 10);
  return null;
}

/**
 * Variante preseleccionada al abrir la ficha (regla de Jose, 2026-12-05:
 * foto principal, precio de tarjeta y configuración de apertura deben ser
 * LA MISMA configuración). El precio base del producto refleja la
 * configuración de su foto principal, así que la variante por defecto es
 * la que coincide con ese precio; si la foto es un montaje por cantidad,
 * se exige además que coincida la cantidad de cámaras de la foto. Sin
 * coincidencia se cae a la primera variante (comportamiento histórico).
 * NO cambia ningún precio: solo elige cuál configuración abre.
 */
export function storefrontDefaultVariant(
  product: { price_client: number; price_business: number },
  variants: StorefrontProductVariant[],
  primaryImageUrl: string | null,
): StorefrontProductVariant | null {
  if (variants.length === 0) return null;
  const eps = 0.005;
  const samePrice = (v: StorefrontProductVariant) =>
    Math.abs(v.price_client - product.price_client) < eps &&
    Math.abs(v.price_business - product.price_business) < eps;
  const photoCameras = storefrontPhotoConfigCameras(primaryImageUrl);
  const byPrice = variants.filter(samePrice);
  if (photoCameras != null) {
    const match = byPrice.find(
      (v) => v.option_values?.cameras === String(photoCameras),
    );
    if (match) return match;
  }
  if (byPrice.length > 0) return byPrice[0];
  if (photoCameras != null) {
    const match =
      variants.find(
        (v) =>
          v.option_values?.cameras === String(photoCameras) &&
          v.option_values?.hardDrive === "No Hard Drive",
      ) ??
      variants.find((v) => v.option_values?.cameras === String(photoCameras));
    if (match) return match;
  }
  return variants[0];
}

export function storefrontPrimaryImageUrl(
  product: StorefrontProduct,
): string | null {
  const imgs = product.product_images.slice().sort((a, b) => {
    if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
    return (a.sort_order ?? 0) - (b.sort_order ?? 0);
  });
  const primary = imgs.find((i) => i.is_primary) ?? imgs[0];
  return primary?.url ?? null;
}

/** Fecha de creación dentro de los últimos `days` días (ISO u otro formato parseable por `Date`). */
export function isNewFromCreatedAt(
  createdAt: string | undefined | null,
  days: number = STOREFRONT_PRODUCT_NEW_DAYS,
): boolean {
  const raw = createdAt?.trim();
  if (!raw) return false;
  const created = Date.parse(raw);
  if (Number.isNaN(created)) return false;
  const limitMs = days * 24 * 60 * 60 * 1000;
  return Date.now() - created <= limitMs;
}

/** Producto creado hace menos de {@link STOREFRONT_PRODUCT_NEW_DAYS} días (según `created_at`). */
export function isStorefrontProductNew(
  product: StorefrontProduct,
  days: number = STOREFRONT_PRODUCT_NEW_DAYS,
): boolean {
  return isNewFromCreatedAt(product.created_at, days);
}

export function storefrontProductDisplayName(
  product: Pick<StorefrontProduct, "name" | "name_en">,
  locale: string,
): string {
  if (locale === "en") return product.name_en?.trim() || product.name;
  return product.name;
}

export function storefrontLocalizedText(
  locale: string,
  esValue: string,
  enValue: string | null | undefined,
): string {
  if (locale === "en") return enValue?.trim() || esValue;
  return esValue;
}
