"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { StorefrontProductGrid } from "@/components/store/StorefrontProductGrid";
import { useCartProductsMap } from "@/components/store/useCartProductsMap";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import { useRecentlyViewed } from "@/lib/store-recently-viewed";

/**
 * Riel «Vistos recientemente» (mejora UX 2026-12-14, ronda 2):
 * el historial de fichas del propio visitante, leído de
 * localStorage (lib/store-recently-viewed) e hidratado con la
 * misma API por ids del carrito, que resuelve el precio según el
 * nivel del visitante: la paridad de precios queda del lado del
 * servidor, como en el carrito y el comparador. Sin historial (o
 * solo el producto actual) no pinta nada: es un bloque auxiliar
 * de recuperación, nunca un estorbo.
 */
export function RecentlyViewedRail({
  priceTier,
  excludeId,
  limit = 8,
  staticQueryString,
}: {
  priceTier: StorefrontPriceTier;
  /** Producto que no debe repetirse (la ficha que se está viendo). */
  excludeId?: string;
  limit?: number;
  /**
   * Árbol público cacheable `(pub)`: se reenvía a las tarjetas
   * para que no lean `useSearchParams()` (bailout CSR del ISR).
   */
  staticQueryString?: string;
}) {
  const { t } = useI18n();
  const ids = useRecentlyViewed()
    .filter((id) => id !== excludeId)
    .slice(0, limit);
  const { productsById, loading } = useCartProductsMap(ids, {
    enabled: ids.length > 0,
  });
  const products = ids
    .map((id) => productsById[id])
    .filter((p) => p !== undefined);
  if (ids.length === 0 || loading || products.length === 0) return null;
  return (
    <section
      aria-label={t("storefront.recentlyViewed.title")}
      className="mt-12 sm:mt-14"
    >
      <h2 className="text-xl font-semibold tracking-tight text-foreground">
        {t("storefront.recentlyViewed.title")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t("storefront.recentlyViewed.subtitle")}
      </p>
      <div className="mt-5">
        <StorefrontProductGrid
          products={products}
          priceTier={priceTier}
          staticQueryString={staticQueryString}
          gridClassName="sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-4"
        />
      </div>
    </section>
  );
}
