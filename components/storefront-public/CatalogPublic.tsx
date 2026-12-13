/**
 * Páginas de categoría/subcategoría `/catalog/<...>` del árbol público
 * cacheable (proyecto de caché de borde, 2026-12-12). Gemelas de
 * `app/(main)/catalog/[...slug]/page.tsx`: mismos servicios y
 * presentación, tier «client», idioma del segmento y catálogo saneado
 * antes de renderizar. La paginación llega ya separada del slug (la
 * ruta catch-all retira el sufijo interno `page/<N>`).
 */
import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { StorefrontCatalogDocumentTitle } from "@/components/store/StorefrontCatalogDocumentTitle";
import { StorefrontLocalizedName } from "@/components/store/StorefrontLocalizedName";
import { StorefrontProductCatalog } from "@/components/store/StorefrontProductCatalog";
import type { Locale } from "@/components/i18n/translations";
import { toPublicCatalogPageData } from "@/lib/storefront-public";
import { pubPageSearchParams } from "./utils";
import {
  getStorefrontCategoryBySlug,
  getStorefrontSubcategoryInCategoryBySlug,
} from "@/modules/catalog/storefront-categories.service";
import { loadStorefrontCatalogPage } from "@/modules/catalog/storefront-catalog.service";
import {
  storefrontLocalizedText,
  storefrontProductDisplayName,
} from "@/modules/catalog/storefront-product.shared";
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import { breadcrumbJsonLd, itemListJsonLd, socialMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/seo/JsonLd";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";
import { notFound } from "next/navigation";

export async function catalogMetadata(
  locale: Locale,
  segments: string[],
): Promise<Metadata> {
  if (segments.length === 1) {
    const category = await getStorefrontCategoryBySlug(segments[0]);
    if (!category) return { title: locale === "en" ? "Catalog" : "Catálogo" };
    const categoryName = storefrontLocalizedText(
      locale,
      category.name,
      category.nameEn,
    );
    const catalogLabel = locale === "en" ? "Catalog" : "Catálogo";
    // Conteo real de productos activos de la categoría (SEO 2026-12-09).
    let productCount: number | null = null;
    try {
      const supabase = await getCatalogSupabase();
      const { count } = await supabase
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("active", true)
        .eq("category_id", category.id);
      productCount = count ?? null;
    } catch {
      productCount = null;
    }
    const description =
      locale === "en"
        ? `Buy ${categoryName} at Global Computers USA${productCount ? `: ${productCount} products` : ""} with shipping across the US and installation in Florida.`
        : `Compra ${categoryName} en Global Computers USA${productCount ? `: ${productCount} productos` : ""} con envío a todo EE. UU. e instalación en Florida.`;
    return {
      title: `${categoryName} | ${catalogLabel}`,
      description,
      alternates: { canonical: `/catalog/${category.slug}` },
      ...socialMetadata({
        title: `${categoryName} | ${catalogLabel} | Global Computers USA`,
        description,
        path: `/catalog/${category.slug}`,
      }),
    };
  }

  if (segments.length === 2) {
    const category = await getStorefrontCategoryBySlug(segments[0]);
    if (!category) return { title: locale === "en" ? "Catalog" : "Catálogo" };
    const subcategory = await getStorefrontSubcategoryInCategoryBySlug(
      category.id,
      segments[1],
    );
    if (!subcategory) return { title: locale === "en" ? "Catalog" : "Catálogo" };
    const categoryName = storefrontLocalizedText(
      locale,
      category.name,
      category.nameEn,
    );
    const subcategoryName = storefrontLocalizedText(
      locale,
      subcategory.name,
      subcategory.nameEn,
    );
    const catalogLabel = locale === "en" ? "Catalog" : "Catálogo";
    // Conteo real de productos activos de la subcategoría (SEO 2026-12-09).
    let productCount: number | null = null;
    try {
      const supabase = await getCatalogSupabase();
      const { count } = await supabase
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("active", true)
        .eq("subcategory_id", subcategory.id);
      productCount = count ?? null;
    } catch {
      productCount = null;
    }
    const description =
      locale === "en"
        ? `Buy ${subcategoryName} (${categoryName}) at Global Computers USA${productCount ? `: ${productCount} products` : ""} with shipping across the US.`
        : `Compra ${subcategoryName} (${categoryName}) en Global Computers USA${productCount ? `: ${productCount} productos` : ""} con envío a todo EE. UU.`;
    return {
      title: `${categoryName} — ${subcategoryName} | ${catalogLabel}`,
      description,
      alternates: {
        canonical: `/catalog/${category.slug}/${subcategory.slug}`,
      },
      ...socialMetadata({
        title: `${categoryName} — ${subcategoryName} | ${catalogLabel} | Global Computers USA`,
        description,
        path: `/catalog/${category.slug}/${subcategory.slug}`,
      }),
    };
  }

  return { title: locale === "en" ? "Catalog" : "Catálogo" };
}

export async function PublicCatalogPage({
  locale,
  segments,
  page,
}: {
  locale: Locale;
  segments: string[];
  page: number;
}) {
  if (segments.length === 1) {
    const categorySlug = segments[0];
    const category = await getStorefrontCategoryBySlug(categorySlug);
    if (!category) notFound();

    const priceTier = "client" as const;
    const rawCatalog = await loadStorefrontCatalogPage(
      { kind: "category", categoryId: category.id },
      pubPageSearchParams(page),
      priceTier,
      locale,
    );
    const catalog = toPublicCatalogPageData(rawCatalog);
    // ItemList del listado (vuelta SEO 8): solo los productos que esta
    // página sirve, con su posición real dentro del total filtrado.
    const catalogItemList = itemListJsonLd({
      name: storefrontLocalizedText(locale, category.name, category.nameEn),
      path: `/catalog/${category.slug}`,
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
              name: storefrontLocalizedText(
                locale,
                category.name,
                category.nameEn,
              ),
            },
          ])}
        />
        <StorefrontCatalogDocumentTitle
          categoryName={category.name}
          categoryNameEn={category.nameEn}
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
                      name={category.name}
                      nameEn={category.nameEn}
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
                    name={category.name}
                    nameEn={category.nameEn}
                  />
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

  if (segments.length === 2) {
    const [categorySlug, subcategorySlug] = segments;
    if (!categorySlug || !subcategorySlug) {
      notFound();
    }

    const category = await getStorefrontCategoryBySlug(categorySlug);
    if (!category) notFound();

    const subcategory = await getStorefrontSubcategoryInCategoryBySlug(
      category.id,
      subcategorySlug,
    );
    if (!subcategory) notFound();

    const priceTier = "client" as const;
    const rawCatalog = await loadStorefrontCatalogPage(
      { kind: "subcategory", subcategoryId: subcategory.id },
      pubPageSearchParams(page),
      priceTier,
      locale,
    );
    const catalog = toPublicCatalogPageData(rawCatalog);
    // ItemList del listado (vuelta SEO 8): solo los productos que esta
    // página sirve, con su posición real dentro del total filtrado.
    const catalogItemList = itemListJsonLd({
      name: `${storefrontLocalizedText(locale, category.name, category.nameEn)} — ${storefrontLocalizedText(locale, subcategory.name, subcategory.nameEn)}`,
      path: `/catalog/${category.slug}/${subcategory.slug}`,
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
              name: storefrontLocalizedText(
                locale,
                category.name,
                category.nameEn,
              ),
              path: `/catalog/${category.slug}`,
            },
            {
              name: storefrontLocalizedText(
                locale,
                subcategory.name,
                subcategory.nameEn,
              ),
            },
          ])}
        />
        <StorefrontCatalogDocumentTitle
          categoryName={category.name}
          categoryNameEn={category.nameEn}
          subcategoryName={subcategory.name}
          subcategoryNameEn={subcategory.nameEn}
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
                      name={category.name}
                      nameEn={category.nameEn}
                    />
                  ),
                  href: `/catalog/${category.slug}`,
                },
                {
                  label: (
                    <StorefrontLocalizedName
                      name={subcategory.name}
                      nameEn={subcategory.nameEn}
                    />
                  ),
                  href: `/catalog/${category.slug}/${subcategory.slug}`,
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
                    name={subcategory.name}
                    nameEn={subcategory.nameEn}
                  />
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

  notFound();
}
