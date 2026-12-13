/**
 * Saneado de precios para el escaparate PÚBLICO cacheable (proyecto de
 * caché de borde, 2026-12-12; diseño en
 * HF/proyecto_cache_borde_20261212.md §3.3).
 *
 * Los DTO de vitrina (`StorefrontProduct`, `StorefrontProductDetail`,
 * variantes y facetas) llevan AMBOS precios (`price_client` y
 * `price_business`) porque el árbol dinámico resuelve el tier por sesión
 * en el cliente. Un artefacto cacheado y compartido entre visitantes no
 * puede contener valores de compañía en ninguna forma: ni en el HTML ni
 * en el payload RSC embebido.
 *
 * Estas funciones devuelven COPIAS donde todo campo de compañía queda
 * sobrescrito con el valor público equivalente:
 * - `price_business` := `price_client` (producto y variantes),
 * - `discount_business_pct` := 0,
 * - `facets.priceBusiness` := `facets.priceClient`.
 *
 * El árbol público renderiza siempre con tier «client», así que ningún
 * componente lee esos campos para mostrar: el saneado no cambia ni un
 * céntimo visible, solo garantiza que el valor de compañía no existe en
 * lo que se cachea. Los originales nunca se mutan.
 *
 * SOLO para datos que vayan al árbol público `(pub)`. El árbol dinámico
 * `(main)` no usa estas funciones: ahí el tier por sesión manda.
 */
import type {
  StorefrontProduct,
  StorefrontProductVariant,
} from "@/modules/catalog/storefront-product.shared";
import type { StorefrontCatalogPageData } from "@/modules/catalog/storefront-catalog.shared";
import type { StorefrontProductDetail } from "@/modules/catalog/storefront-product-detail.service";
import type { PurchaseSuggestion } from "@/modules/catalog/storefront-suggestions.service";

export function toPublicStorefrontVariant(
  variant: StorefrontProductVariant,
): StorefrontProductVariant {
  if (variant.price_business === variant.price_client) return variant;
  return { ...variant, price_business: variant.price_client };
}

export function toPublicStorefrontProduct(
  product: StorefrontProduct,
): StorefrontProduct {
  return {
    ...product,
    price_business: product.price_client,
    discount_business_pct: 0,
    variants: product.variants
      ? product.variants.map(toPublicStorefrontVariant)
      : product.variants,
  };
}

export function toPublicStorefrontProductList(
  products: StorefrontProduct[],
): StorefrontProduct[] {
  return products.map(toPublicStorefrontProduct);
}

export function toPublicCatalogPageData(
  data: StorefrontCatalogPageData,
): StorefrontCatalogPageData {
  return {
    ...data,
    products: data.products.map(toPublicStorefrontProduct),
    facets: {
      ...data.facets,
      priceBusiness: { ...data.facets.priceClient },
    },
  };
}

/**
 * Sugerencias de compra completa de la ficha: casi todas llevan el
 * producto en `.product`; la de switch PoE lo lleva dentro de cada
 * opción de `.options`. Se sanean ambas formas.
 */
export function toPublicPurchaseSuggestions(
  suggestions: PurchaseSuggestion[],
): PurchaseSuggestion[] {
  return suggestions.map((suggestion) => {
    if (suggestion.kind === "poe-switch") {
      return {
        ...suggestion,
        options: suggestion.options.map((option) => ({
          ...option,
          product: toPublicStorefrontProduct(option.product),
        })),
      };
    }
    return {
      ...suggestion,
      product: toPublicStorefrontProduct(suggestion.product),
    };
  });
}

export function toPublicProductDetail(
  detail: StorefrontProductDetail,
): StorefrontProductDetail {
  return {
    ...detail,
    price_business: detail.price_client,
    discount_business_pct: 0,
    variants: detail.variants.map(toPublicStorefrontVariant),
  };
}
