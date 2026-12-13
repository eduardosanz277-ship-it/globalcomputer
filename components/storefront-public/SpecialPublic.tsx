/**
 * Listados especiales `/products/featured` y `/products/offers` del
 * árbol público cacheable (proyecto de caché de borde, 2026-12-12).
 * Gemelos de las páginas de `app/(main)/products/featured|offers`:
 * mismo servicio, misma presentación, tier «client», idioma del
 * segmento y catálogo saneado antes de renderizar.
 */
import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { StorefrontProductCatalog } from "@/components/store/StorefrontProductCatalog";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import type { Locale } from "@/components/i18n/translations";
import { loadStorefrontCatalogPage } from "@/modules/catalog/storefront-catalog.service";
import { storefrontProductDisplayName } from "@/modules/catalog/storefront-product.shared";
import { itemListJsonLd } from "@/lib/seo";
import { JsonLd } from "@/components/seo/JsonLd";
import { toPublicCatalogPageData } from "@/lib/storefront-public";
import { pubPageSearchParams } from "./utils";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";

export type SpecialListingKind = "featured" | "offers";

const COPY: Record<
  SpecialListingKind,
  {
    path: string;
    titleEs: string;
    titleEn: string;
    descriptionEs: string;
    descriptionEn: string;
    headingEs: string;
    headingEn: string;
    crumbEs: string;
    crumbEn: string;
  }
> = {
  featured: {
    path: "/products/featured",
    titleEs: "Productos destacados",
    titleEn: "Featured products",
    descriptionEs:
      "Catálogo de productos destacados activos en la tienda: cámaras, grabadoras, kits y accesorios.",
    descriptionEn:
      "Catalog of featured active products in the store: cameras, recorders, kits, and accessories.",
    headingEs: "Productos destacados",
    headingEn: "Featured products",
    crumbEs: "Destacados",
    crumbEn: "Featured",
  },
  offers: {
    path: "/products/offers",
    titleEs: "Ofertas",
    titleEn: "Offers",
    descriptionEs:
      "Catálogo de productos en oferta: cámaras, grabadoras, kits y accesorios.",
    descriptionEn:
      "Catalog of products currently on offer: cameras, recorders, kits, and accessories.",
    headingEs: "Ofertas que suman",
    headingEn: "Great offers",
    crumbEs: "Ofertas",
    crumbEn: "Offers",
  },
};

export function specialMetadata(
  kind: SpecialListingKind,
  locale: Locale,
): Metadata {
  const copy = COPY[kind];
  return {
    title: locale === "en" ? copy.titleEn : copy.titleEs,
    description: locale === "en" ? copy.descriptionEn : copy.descriptionEs,
    alternates: { canonical: copy.path },
  };
}

export async function PublicSpecialListingPage({
  kind,
  locale,
  page,
}: {
  kind: SpecialListingKind;
  locale: Locale;
  page: number;
}) {
  const copy = COPY[kind];
  const rawCatalog = await loadStorefrontCatalogPage(
    { kind },
    pubPageSearchParams(page),
    "client",
    locale,
  );
  const catalog = toPublicCatalogPageData(rawCatalog);
  const catalogItemList = itemListJsonLd({
    name: locale === "en" ? copy.titleEn : copy.titleEs,
    path: copy.path,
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
      <div className="gc-m-unstick sticky top-[calc(var(--site-header-height)+var(--site-back-band-height))] z-30 h-[var(--site-crumb-bar-height)] bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
          <MarketingBreadcrumb
            items={[
              { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
              {
                label: <LocalizedText es="Catálogo" en="Catalog" />,
                href: "/products",
              },
              {
                label: (
                  <LocalizedText es={copy.crumbEs} en={copy.crumbEn} />
                ),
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
                <LocalizedText es={copy.headingEs} en={copy.headingEn} />
              }
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
            />
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 pb-6 sm:px-6 lg:px-8">
        <StorefrontProductCatalog
          catalog={catalog}
          priceTier="client"
          staticQueryString={page > 1 ? `page=${page}` : ""}
        />
      </div>
    </main>
  );
}
