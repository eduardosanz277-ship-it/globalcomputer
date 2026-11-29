/**
 * Carga de variantes comprables (`product_variants`) para la ficha, el
 * carrito y el checkout.
 *
 * Degradación con gracia: la tabla nace de la migración
 * `20261128213000_product_variants.sql`, que Jose aplica en el panel de
 * Supabase. Mientras no exista, PostgREST responde con error y este servicio
 * devuelve listas vacías: todo producto se comporta como producto simple,
 * igual que antes de esta función.
 */

import { failOnNetworkError } from "@/lib/errors/rsc-network-error";
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import type { StorefrontProductVariant } from "@/modules/catalog/storefront-product.shared";

type VariantRow = {
  id?: unknown;
  sku?: unknown;
  option_values?: unknown;
  price_client?: unknown;
  price_business?: unknown;
  stock?: unknown;
  sort_order?: unknown;
};

function mapVariantRow(row: VariantRow): StorefrontProductVariant | null {
  const sku = row.sku != null ? String(row.sku).trim() : "";
  if (!sku) return null;
  const rawOptions =
    row.option_values && typeof row.option_values === "object"
      ? (row.option_values as Record<string, unknown>)
      : {};
  const optionValues: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawOptions)) {
    if (value != null && String(value).trim() !== "") {
      optionValues[key] = String(value);
    }
  }
  return {
    id: row.id != null ? String(row.id) : sku,
    sku,
    option_values: optionValues,
    price_client: Number(row.price_client ?? 0),
    price_business: Number(row.price_business ?? 0),
    stock: Number(row.stock ?? 0),
    sort_order: Number(row.sort_order ?? 0),
  };
}

/**
 * Variantes activas agrupadas por producto. Sin tabla (o sin filas) devuelve
 * un mapa vacío o sin la clave del producto: el llamador trata ambos casos
 * como «producto simple».
 */
export async function listProductVariantsByProductIds(
  productIds: string[],
): Promise<Map<string, StorefrontProductVariant[]>> {
  const result = new Map<string, StorefrontProductVariant[]>();
  const unique = [...new Set(productIds.filter((id) => id && id.trim() !== ""))];
  if (unique.length === 0) return result;

  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("product_variants")
    .select(
      "id, product_id, sku, option_values, price_client, price_business, stock, sort_order",
    )
    .in("product_id", unique)
    .eq("active", true)
    .order("sort_order", { ascending: true });

  if (error) {
    failOnNetworkError(error);
    // Tabla aún no creada (migración pendiente) o error de lectura: se
    // degrada a «sin variantes» sin romper la página ni el carrito.
    console.warn(
      "[storefront] listProductVariantsByProductIds sin variantes:",
      error.message,
    );
    return result;
  }

  for (const raw of (data ?? []) as Record<string, unknown>[]) {
    const variant = mapVariantRow(raw as VariantRow);
    if (!variant) continue;
    const productId = raw.product_id != null ? String(raw.product_id) : "";
    if (!productId) continue;
    const list = result.get(productId) ?? [];
    list.push(variant);
    result.set(productId, list);
  }
  return result;
}

export async function listProductVariants(
  productId: string,
): Promise<StorefrontProductVariant[]> {
  const byProduct = await listProductVariantsByProductIds([productId]);
  return byProduct.get(productId) ?? [];
}
