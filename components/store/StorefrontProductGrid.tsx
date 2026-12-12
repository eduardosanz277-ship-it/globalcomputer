"use client";

import { StorefrontProductCard } from "@/components/store/StorefrontProductCard";
import { useI18n } from "@/components/i18n/I18nProvider";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import type { StorefrontProduct } from "@/modules/catalog/storefront-product.shared";
import { cn } from "@/utils/cn";
import { inter } from "@/lib/fonts/inter";


export function StorefrontProductGrid({
  products,
  priceTier,
  gridClassName,
  prioritizeFirstImage = false,
  staticQueryString,
}: {
  products: StorefrontProduct[];
  priceTier: StorefrontPriceTier;
  gridClassName?: string;
  /**
   * Árbol público cacheable `(pub)`: se reenvía a las tarjetas para que
   * no lean `useSearchParams()` (bailout CSR que impide el ISR). Sin
   * esta prop, las tarjetas leen la query viva como siempre.
   */
  staticQueryString?: string;
  /**
   * SEO4-3 (2026-12-12): solo los listados principales lo activan; la imagen
   * de la primera tarjeta se sirve con priority + fetchPriority="high" por
   * ser la candidata a LCP de la página.
   */
  prioritizeFirstImage?: boolean;
}) {
  const { t } = useI18n();

  if (products.length === 0) {
    return (
      <p
        className="notranslate rounded-2xl border border-dashed border-border/60 bg-card/40 px-6 py-12 text-center text-sm text-muted-foreground"
        translate="no"
      >
        {t("storefront.grid.emptySection")}
      </p>
    );
  }

  return (
    /**
     * `notranslate`: la parrilla es una lista que React re-renderiza al
     * paginar o cambiar el tamaño de página; si el traductor automático del
     * navegador reescribe los textos de las tarjetas, React falla al
     * insertar o retirar nodos y la página cae en el error boundary.
     */
    <ul
      className={cn(
        "notranslate grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5",
        gridClassName,
      )}
      translate="no"
    >
      {products.map((p, index) => (
        <StorefrontProductCard
          key={p.id}
          product={p}
          priceTier={priceTier}
          interClassName={inter.className}
          imagePriority={prioritizeFirstImage && index === 0}
          staticQueryString={staticQueryString}
        />
      ))}
    </ul>
  );
}
