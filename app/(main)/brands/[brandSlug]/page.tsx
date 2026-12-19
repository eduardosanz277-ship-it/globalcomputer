import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { StorefrontListingBackLink } from "@/components/store/StorefrontListingBackLink";
import { StorefrontLocalizedName } from "@/components/store/StorefrontLocalizedName";
import { StorefrontProductCatalog } from "@/components/store/StorefrontProductCatalog";
import { StorefrontTieredDocumentTitle } from "@/components/store/StorefrontTieredDocumentTitle";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { loadStorefrontCatalogPage } from "@/modules/catalog/storefront-catalog.service";
import { getBrandBySlug } from "@/modules/catalog/storefront-products.service";
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import { breadcrumbJsonLd, itemListJsonLd, socialMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  storefrontLocalizedText,
  storefrontProductDisplayName,
} from "@/modules/catalog/storefront-product.shared";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";
import { notFound, redirect } from "next/navigation";

export const dynamic = "force-dynamic";


type Props = {
  params: { brandSlug: string };
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { brandSlug } = await Promise.resolve(params);
  const locale = await getServerLocale();
  const catalogLabel = locale === "en" ? "Catalog" : "Catálogo";
  const brand = await getBrandBySlug(brandSlug);
  if (!brand) {
    return {
      title: locale === "en" ? `Brand | ${catalogLabel}` : `Marca | ${catalogLabel}`,
    };
  }
  const displayName = storefrontLocalizedText(locale, brand.name, brand.nameEn);
  // Descripción con el conteo real de productos activos de la marca
  // (auditoría SEO 2026-12-09: antes era la plantilla «Productos de X.»).
  let productCount: number | null = null;
  try {
    const supabase = await getCatalogSupabase();
    const { count } = await supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("active", true)
      .eq("brand_id", brand.id);
    productCount = count ?? null;
  } catch {
    productCount = null;
  }
  const countText =
    productCount && productCount > 0
      ? locale === "en"
        ? `${productCount} products`
        : `${productCount} productos`
      : locale === "en"
        ? "Security products"
        : "Productos de seguridad";
  const desc =
    locale === "en"
      ? `Buy ${displayName} at Global Computers USA: ${countText} with shipping across the US and installation in Florida.`
      : `Compra ${displayName} en Global Computers USA: ${countText} con envío a todo EE. UU. e instalación en Florida.`;
  return {
    title: `${displayName} | ${catalogLabel}`,
    description: desc,
    alternates: { canonical: `/brands/${brand.slug}` },
    ...socialMetadata({
      title: `${displayName} | ${catalogLabel} | Global Computers USA`,
      description: desc,
      path: `/brands/${brand.slug}`,
    }),
  };
}

export default async function BrandPage({ params, searchParams }: Props) {
  const { brandSlug } = await Promise.resolve(params);
  const brand = await getBrandBySlug(brandSlug);
  if (!brand) notFound();
  if (brand.slug !== brandSlug) {
    redirect(`/brands/${brand.slug}`);
  }

  const [resolvedSearchParams, user, locale] = await Promise.all([
    searchParams,
    getCurrentUserService(),
    getServerLocale(),
  ]);
  const priceTier = resolveStorefrontPriceTier(user?.role);
  const catalog = await loadStorefrontCatalogPage(
    { kind: "brand", brandId: brand.id, brandSlug: brand.slug },
    resolvedSearchParams ?? {},
    priceTier,
    locale,
  );
  // ItemList del listado (vuelta SEO 7): solo los productos que esta
  // página sirve, con su posición real dentro del total filtrado.
  const catalogItemList = itemListJsonLd({
    name: storefrontLocalizedText(locale, brand.name, brand.nameEn),
    path: `/brands/${brand.slug}`,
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
      <JsonLd
        data={breadcrumbJsonLd([
          { name: locale === "en" ? "Home" : "Inicio", path: "/" },
          {
            name: locale === "en" ? "Catalog" : "Catálogo",
            path: "/products",
          },
          {
            name: storefrontLocalizedText(locale, brand.name, brand.nameEn),
          },
        ])}
      />
      {/*
        Banda «Volver» fija bajo el header, como en la ficha: regreso con
        el historial real y, sin historial (aterrizaje directo), respaldo
        a la página principal.
      */}
      <StorefrontListingBackLink className={inter.className} fallbackHref="/" />
      <StorefrontTieredDocumentTitle
        primaryName={brand.name}
        primaryNameEn={brand.nameEn}
      />
      <div className="gc-m-unstick sticky top-[calc(var(--site-header-height)+var(--site-back-band-height))] z-30 h-[var(--site-crumb-bar-height)] bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
          <MarketingBreadcrumb
            className={inter.className}
            items={[
              { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
              {
                label: <LocalizedText es="Catálogo" en="Catalog" />,
                href: "/products",
              },
              {
                label: (
                  <StorefrontLocalizedName
                    name={brand.name}
                    nameEn={brand.nameEn}
                  />
                ),
              },
            ]}
          />
        </div>
      </div>
      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 pb-3 sm:px-6 md:pb-4 lg:px-8">
          <div className="mt-2">
            <HomeSectionHeading
              headingLevel="h1"
              align="left"
              title={
                <StorefrontLocalizedName
                  name={brand.name}
                  nameEn={brand.nameEn}
                />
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
