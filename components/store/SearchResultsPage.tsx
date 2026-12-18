import { LocalizedText } from "@/components/i18n/LocalizedText";
import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { StorefrontListingBackLink } from "@/components/store/StorefrontListingBackLink";
import { StorefrontProductCatalog } from "@/components/store/StorefrontProductCatalog";
import type { Locale } from "@/components/i18n/translations";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import type { StorefrontCatalogPageData } from "@/modules/catalog/storefront-catalog.shared";
import { storefrontProductDisplayName } from "@/modules/catalog/storefront-product.shared";
import { itemListJsonLd } from "@/lib/seo";
import { JsonLd } from "@/components/seo/JsonLd";
import { inter } from "@/lib/fonts/inter";


type Props = {
  catalog: StorefrontCatalogPageData;
  priceTier: StorefrontPriceTier;
  query: string;
  locale: Locale;
  /**
   * Árbol público cacheable `(pub)`: se reenvía al catálogo para que no
   * lea `useSearchParams()` (bailout CSR que impide el ISR).
   */
  staticQueryString?: string;
};

export function SearchResultsPage({
  catalog,
  priceTier,
  query,
  locale,
  staticQueryString,
}: Props) {
  const title =
    query && locale === "en"
      ? `Search results for "${query}"`
      : query
        ? `Resultados para "${query}"`
        : null;
  // ItemList del listado (vuelta SEO 8): solo los productos que esta
  // página sirve, con su posición real dentro del total filtrado.
  const catalogItemList = itemListJsonLd({
    name: title ?? (locale === "en" ? "All products" : "Todos los productos"),
    path: "/products",
    totalItems: catalog.filteredCount,
    startPosition: catalog.query.page * catalog.query.pageSize + 1,
    items: catalog.products.map((product) => ({
      name: storefrontProductDisplayName(product, locale),
      path: `/products/${product.slug}`,
      priceClient: product.price_client,
      inStock: product.stock > 0,
    })),
  });

  return (
    <main className="min-h-[60vh] bg-gradient-to-b from-muted/25 to-background">
      {catalogItemList ? <JsonLd data={catalogItemList} /> : null}
      {/*
        Banda «Volver» fija bajo el header, como en la ficha: regreso con
        el historial real y, sin historial (aterrizaje directo), respaldo
        a la página principal. Cubre el catálogo general y la búsqueda,
        que comparten esta plantilla.
      */}
      <StorefrontListingBackLink className={inter.className} fallbackHref="/" />
      <div className="gc-m-unstick sticky top-[calc(var(--site-header-height)+var(--site-back-band-height))] z-30 h-[var(--site-crumb-bar-height)] bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
          <MarketingBreadcrumb
            items={[
              { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
              {
                label: <LocalizedText es="Catálogo" en="Catalog" />,
                href: "/products",
              },
            ]}
            className={inter.className}
          />
        </div>
      </div>
      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 pb-3 sm:px-6 md:pb-4 lg:px-8">
          <div className="mt-2">
            <HomeSectionHeading
              align="left"
              headingLevel="h1"
              title={
                title ?? <LocalizedText es="Todos los productos" en="All products" />
              }
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
            />
          </div>
        </div>
      </div>

      {catalog.unmatchedSearchTerms &&
      catalog.unmatchedSearchTerms.length > 0 ? (
        // Aviso de términos sin coincidencia (ronda UX 30,
        // 2026-12-17): la búsqueda de una marca o modelo que no se
        // vende devolvía cientos de productos de otras marcas como
        // si fueran la coincidencia pedida. El aviso nombra el
        // término y deja claro que lo de abajo es lo más parecido,
        // sin afirmar de más (puede ser un error al escribirlo).
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <p
            role="status"
            className="mt-4 rounded-xl border border-[#357fd2]/30 bg-[#357fd2]/5 px-4 py-3 text-sm text-foreground"
          >
            <LocalizedText
              es={`Sin coincidencias exactas para ${catalog.unmatchedSearchTerms
                .map((term) => `«${term}»`)
                .join(", ")}: puede que no vendamos esa marca o modelo, o que se escriba de otra forma. Te mostramos lo más parecido al resto de tu búsqueda.`}
              en={`No exact matches for ${catalog.unmatchedSearchTerms
                .map((term) => `"${term}"`)
                .join(", ")}: we may not carry that brand or model, or it may be spelled differently. Here are the closest matches for the rest of your search.`}
            />
          </p>
        </div>
      ) : null}
      <div className="mx-auto max-w-7xl px-4 pb-6 sm:px-6 lg:px-8">
        <StorefrontProductCatalog
          catalog={catalog}
          priceTier={priceTier}
          staticQueryString={staticQueryString}
        />
      </div>
    </main>
  );
}
