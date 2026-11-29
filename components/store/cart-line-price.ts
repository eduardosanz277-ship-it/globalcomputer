import {
  resolveStorefrontUnitPrice,
  type StorefrontPriceTier,
} from "@/lib/storefront-pricing";
import {
  findStorefrontVariantBySku,
  type StorefrontProduct,
} from "@/modules/catalog/storefront-product.shared";
import type { GcCartItem } from "@/lib/store-cart";

/**
 * Precio unitario de una línea: si la línea trae variante, manda el precio
 * de la variante (con el descuento del producto aplicado, igual que el
 * precio simple); sin variante, el precio del producto.
 */
export function cartLineUnitPrice(
  product: StorefrontProduct,
  tier: StorefrontPriceTier,
  variantSku?: string,
): number {
  const variant = findStorefrontVariantBySku(product.variants, variantSku);
  if (!variant) return resolveStorefrontUnitPrice(product, tier);
  return resolveStorefrontUnitPrice(
    {
      ...product,
      price_client: variant.price_client,
      price_business: variant.price_business,
    },
    tier,
  );
}

export function computeCartSubtotal(
  items: GcCartItem[],
  productsById: Record<string, StorefrontProduct>,
  tier: StorefrontPriceTier,
): number {
  return items.reduce((sum, line) => {
    const p = productsById[line.productId];
    if (!p) return sum;
    return sum + cartLineUnitPrice(p, tier, line.variantSku) * line.qty;
  }, 0);
}
