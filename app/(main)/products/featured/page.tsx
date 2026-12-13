import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { StorefrontProductCatalog } from "@/components/store/StorefrontProductCatalog";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { loadStorefrontCatalogPage } from "@/modules/catalog/storefront-catalog.service";
import { storefrontProductDisplayName } from "@/modules/catalog/storefront-product.shared";
import { itemListJsonLd } from "@/lib/seo";
import { JsonLd } from "@/components/seo/JsonLd";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  if (locale === "en") {
    return {
      title: "Featured products",
      description:
        "Catalog of featured active products in the store: cameras, recorders, kits, and accessories.",
      alternates: { canonical: "/products/featured" },
    };
  }
  return {
    title: "Productos destacados",
    description:
      "Catálogo de productos destacados activos en la tienda: cámaras, grabadoras, kits y accesorios.",
    alternates: { canonical: "/products/featured" },
  };
}


type Props = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ProductosDestacadosPage({ searchParams }: Props) {
  const [resolvedSearchParams, user, locale] = await Promise.all([
    searchParams,
    getCurrentUserService(),
    getServerLocale(),
  ]);
  const priceTier = resolveStorefrontPriceTier(user?.role);
  const catalog = await loadStorefrontCatalogPage(
    { kind: "featured" },
    resolvedSearchParams ?? {},
    priceTier,
    locale,
  );
  // ItemList del listado (vuelta SEO 8): solo los productos que esta
  // página sirve, con su posición real dentro del total filtrado.
  const catalogItemList = itemListJsonLd({
    name: locale === "en" ? "Featured products" : "Productos destacados",
    path: "/products/featured",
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
              { label: <LocalizedText es="Destacados" en="Featured" /> },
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
                <LocalizedText es="Productos destacados" en="Featured products" />
              }
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
            />
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 pb-6 sm:px-6 lg:px-8">
        <StorefrontProductCatalog catalog={catalog} priceTier={priceTier} />
      </div>
    </main>
  );
}
