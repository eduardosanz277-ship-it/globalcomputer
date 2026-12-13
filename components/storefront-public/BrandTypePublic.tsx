/**
 * Página de tipo de marca del árbol público cacheable (proyecto de
 * caché de borde, 2026-12-12). Gemela de
 * `app/(main)/brands/[brandSlug]/[brandTypeSlug]/page.tsx`: mismos
 * servicios y presentación, tier «client», idioma del segmento y
 * catálogo saneado antes de renderizar.
 */
import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { StorefrontListingBackLink } from "@/components/store/StorefrontListingBackLink";
import { StorefrontLocalizedName } from "@/components/store/StorefrontLocalizedName";
import { StorefrontProductCatalog } from "@/components/store/StorefrontProductCatalog";
import { StorefrontTieredDocumentTitle } from "@/components/store/StorefrontTieredDocumentTitle";
import type { Locale } from "@/components/i18n/translations";
import { toPublicCatalogPageData } from "@/lib/storefront-public";
import { pubPageSearchParams } from "./utils";
import { loadStorefrontCatalogPage } from "@/modules/catalog/storefront-catalog.service";
import {
  getBrandBySlug,
  getBrandTypeBySlug,
} from "@/modules/catalog/storefront-products.service";
import {
  storefrontLocalizedText,
  storefrontProductDisplayName,
} from "@/modules/catalog/storefront-product.shared";
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import { breadcrumbJsonLd, itemListJsonLd, socialMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/seo/JsonLd";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";
import { notFound, redirect } from "next/navigation";

export async function brandTypeMetadata(
  locale: Locale,
  brandSlug: string,
  brandTypeSlug: string,
): Promise<Metadata> {
  const catalogLabel = locale === "en" ? "Catalog" : "Catálogo";
  const brand = await getBrandBySlug(brandSlug);
  if (!brand) {
    return { title: catalogLabel };
  }
  const typeRow = await getBrandTypeBySlug(brand.id, brandTypeSlug);
  if (!typeRow) {
    return { title: catalogLabel };
  }
  const bName = storefrontLocalizedText(locale, brand.name, brand.nameEn);
  const tName = storefrontLocalizedText(locale, typeRow.name, typeRow.nameEn);
  // Conteo real de productos activos del tipo (auditoría SEO 2026-12-09).
  let productCount: number | null = null;
  try {
    const supabase = await getCatalogSupabase();
    const { count } = await supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("active", true)
      .eq("brand_type_id", typeRow.id);
    productCount = count ?? null;
  } catch {
    productCount = null;
  }
  const description =
    locale === "en"
      ? `Buy ${tName} from ${bName} at Global Computers USA${productCount ? `: ${productCount} products` : ""} with shipping across the US.`
      : `Compra ${tName} de ${bName} en Global Computers USA${productCount ? `: ${productCount} productos` : ""} con envío a todo EE. UU.`;
  return {
    title: `${bName} — ${tName} | ${catalogLabel}`,
    description,
    alternates: { canonical: `/brands/${brand.slug}/${typeRow.slug}` },
    ...socialMetadata({
      title: `${bName} — ${tName} | ${catalogLabel} | Global Computers USA`,
      description,
      path: `/brands/${brand.slug}/${typeRow.slug}`,
    }),
  };
}

export async function PublicBrandTypePage({
  locale,
  brandSlug,
  brandTypeSlug,
  page,
}: {
  locale: Locale;
  brandSlug: string;
  brandTypeSlug: string;
  page: number;
}) {
  const brand = await getBrandBySlug(brandSlug);
  if (!brand) notFound();

  const typeRow = await getBrandTypeBySlug(brand.id, brandTypeSlug);
  if (!typeRow) notFound();

  if (brand.slug !== brandSlug || typeRow.slug !== brandTypeSlug) {
    redirect(`/brands/${brand.slug}/${typeRow.slug}`);
  }

  const priceTier = "client" as const;
  const rawCatalog = await loadStorefrontCatalogPage(
    { kind: "brand_type", brandId: brand.id, brandTypeId: typeRow.id },
    pubPageSearchParams(page),
    priceTier,
    locale,
  );
  const catalog = toPublicCatalogPageData(rawCatalog);
  // ItemList del listado (vuelta SEO 7): solo los productos que esta
  // página sirve, con su posición real dentro del total filtrado.
  const catalogItemList = itemListJsonLd({
    name: `${storefrontLocalizedText(locale, brand.name, brand.nameEn)} — ${storefrontLocalizedText(locale, typeRow.name, typeRow.nameEn)}`,
    path: `/brands/${brand.slug}/${typeRow.slug}`,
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
            path: `/brands/${brand.slug}`,
          },
          {
            name: storefrontLocalizedText(
              locale,
              typeRow.name,
              typeRow.nameEn,
            ),
          },
        ])}
      />
      {/*
        Banda «Volver» fija bajo el header, como en la ficha: regreso con
        el historial real y, sin historial (aterrizaje directo), respaldo
        a la vista general de la marca.
      */}
      <StorefrontListingBackLink
        className={inter.className}
        fallbackHref={`/brands/${brand.slug}`}
      />
      <StorefrontTieredDocumentTitle
        primaryName={brand.name}
        primaryNameEn={brand.nameEn}
        secondaryName={typeRow.name}
        secondaryNameEn={typeRow.nameEn}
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
                href: `/brands/${brand.slug}`,
              },
              {
                label: (
                  <StorefrontLocalizedName
                    name={typeRow.name}
                    nameEn={typeRow.nameEn}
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
                <>
                  {/*
                    SEO vuelta 2 (2026-12-11): el H1 incluye la marca.
                    Antes era solo el nombre del tipo y 105 de las 121
                    páginas de tipo compartían H1 con las de otras marcas
                    («Accessories» ×12, «Access Control» ×15…), igual que
                    ya hace el title de la página («Marca — Tipo»).
                  */}
                  <StorefrontLocalizedName
                    name={brand.name}
                    nameEn={brand.nameEn}
                  />
                  {" — "}
                  <StorefrontLocalizedName
                    name={typeRow.name}
                    nameEn={typeRow.nameEn}
                  />
                </>
              }
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
            />
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 pb-6 sm:px-6 lg:px-8">
        <StorefrontProductCatalog
          catalog={catalog}
          priceTier={priceTier}
          staticQueryString={page > 1 ? `page=${page}` : ""}
        />
      </div>
    </main>
  );
}
