import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { StorefrontCatalogDocumentTitle } from "@/components/store/StorefrontCatalogDocumentTitle";
import { StorefrontLocalizedName } from "@/components/store/StorefrontLocalizedName";
import { StorefrontProductCatalog } from "@/components/store/StorefrontProductCatalog";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import {
  getStorefrontCategoryBySlug,
  getStorefrontSubcategoryInCategoryBySlug,
} from "@/modules/catalog/storefront-categories.service";
import { loadStorefrontCatalogPage } from "@/modules/catalog/storefront-catalog.service";
import { storefrontLocalizedText } from "@/modules/catalog/storefront-product.shared";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

type PageParams = { slug: string[] };

type Props = {
  params: Promise<PageParams> | PageParams;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};


async function slugSegments(
  params: Promise<PageParams> | PageParams,
): Promise<string[]> {
  const p = await Promise.resolve(params);
  const s = p.slug;
  return Array.isArray(s) ? s : [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await getServerLocale();
  const segments = await slugSegments(params);
  if (segments.length === 1) {
    const category = await getStorefrontCategoryBySlug(segments[0]);
    if (!category) return { title: locale === "en" ? "Catalog" : "Catálogo" };
    const categoryName = storefrontLocalizedText(
      locale,
      category.name,
      category.nameEn,
    );
    const catalogLabel = locale === "en" ? "Catalog" : "Catálogo";
    return {
      title: `${categoryName} | ${catalogLabel}`,
      description:
        locale === "en"
          ? `Products in the ${categoryName} category.`
          : `Productos en la categoría ${categoryName}.`,
      alternates: { canonical: `/catalog/${category.slug}` },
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
    return {
      title: `${categoryName} — ${subcategoryName} | ${catalogLabel}`,
      description:
        locale === "en"
          ? `Products in ${subcategoryName} (${categoryName}).`
          : `Productos en ${subcategoryName} (${categoryName}).`,
      alternates: {
        canonical: `/catalog/${category.slug}/${subcategory.slug}`,
      },
    };
  }

  return { title: locale === "en" ? "Catalog" : "Catálogo" };
}

export default async function CatalogoSlugPage({ params, searchParams }: Props) {
  const segments = await slugSegments(params);
  const resolvedSearchParams = (await searchParams) ?? {};
  if (segments.length === 1) {
    const categorySlug = segments[0];
    const category = await getStorefrontCategoryBySlug(categorySlug);
    if (!category) notFound();

    const [user, locale] = await Promise.all([
      getCurrentUserService(),
      getServerLocale(),
    ]);
    const priceTier = resolveStorefrontPriceTier(user?.role);
    const catalog = await loadStorefrontCatalogPage(
      { kind: "category", categoryId: category.id },
      resolvedSearchParams,
      priceTier,
      locale,
    );

    return (
      <main className="min-h-[60vh] bg-gradient-to-b from-muted/25 to-background">
        <StorefrontCatalogDocumentTitle
          categoryName={category.name}
          categoryNameEn={category.nameEn}
        />
        <div className="sticky top-[calc(var(--site-header-height)+var(--site-back-band-height))] z-30 h-[var(--site-crumb-bar-height)] bg-card/85 backdrop-blur-md">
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
          <StorefrontProductCatalog catalog={catalog} priceTier={priceTier} />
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

    const [user, locale] = await Promise.all([
      getCurrentUserService(),
      getServerLocale(),
    ]);
    const priceTier = resolveStorefrontPriceTier(user?.role);
    const catalog = await loadStorefrontCatalogPage(
      { kind: "subcategory", subcategoryId: subcategory.id },
      resolvedSearchParams,
      priceTier,
      locale,
    );

    return (
      <main className="min-h-[60vh] bg-gradient-to-b from-muted/25 to-background">
        <StorefrontCatalogDocumentTitle
          categoryName={category.name}
          categoryNameEn={category.nameEn}
          subcategoryName={subcategory.name}
          subcategoryNameEn={subcategory.nameEn}
        />
        <div className="sticky top-[calc(var(--site-header-height)+var(--site-back-band-height))] z-30 h-[var(--site-crumb-bar-height)] bg-card/85 backdrop-blur-md">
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
          <StorefrontProductCatalog catalog={catalog} priceTier={priceTier} />
        </div>
      </main>
    );
  }

  notFound();
}
