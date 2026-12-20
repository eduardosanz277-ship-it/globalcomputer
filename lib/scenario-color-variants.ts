import variantsData from "@/lib/scenario-color-variants.json";

/**
 * Variantes de COLOR para las SUGERENCIAS de la tienda (regla de Jose
 * 2026-12-19 21:39, ampliada 21:40 a TODOS los productos y tipos de
 * sugerencia): cuando el producto base tiene un color definido y el
 * sugerido existe en variantes de color, se sugiere la variante DEL
 * MISMO COLOR; la de otro color nunca va primero ni sustituye a la del
 * color correcto.
 *
 * El mapa lo genera hidden_files/generar_escenarios.py desde el
 * catálogo vivo: `colores` trae el color detectable de cada producto
 * (token de SKU -BK/-WH/-BLACK/-WHITE/.BLn/.WHn o palabra de color en
 * su nombre) y `familias` empareja los gemelos del mismo modelo en
 * distinto color (por núcleo de SKU o por nombre normalizado; en una
 * familia por núcleo, el producto sin token cuenta como la versión
 * blanca/base frente a su gemelo negro). Sin gemelo en el catálogo no
 * hay intercambio: nunca se inventa una variante.
 *
 * No confundir con lib/product-color-variants.ts: ese mapa es por slug
 * y alimenta el selector de color de la ficha, no las sugerencias.
 */
export type ProductColor = "black" | "white";

type VariantsFile = {
  colores: Record<string, ProductColor>;
  familias: Record<string, Partial<Record<ProductColor, string>>>;
};

const data = variantsData as unknown as VariantsFile;

export function getProductColor(productId: string): ProductColor | null {
  return data.colores[productId] ?? null;
}

/** Gemelo del mismo modelo en el color pedido, si existe y es otro. */
export function getSameColorSiblingId(
  productId: string,
  color: ProductColor,
): string | null {
  const fam = data.familias[productId];
  if (!fam) return null;
  const sibling = fam[color];
  return sibling && sibling !== productId ? sibling : null;
}

/** Ids de la familia de variantes del producto (incluido él mismo). */
export function getVariantFamilyIds(productId: string): string[] {
  const fam = data.familias[productId];
  if (!fam) return [productId];
  return [...new Set([productId, ...Object.values(fam)])];
}
