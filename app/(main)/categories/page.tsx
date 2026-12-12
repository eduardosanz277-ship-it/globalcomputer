import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { getStorefrontCategoriesWithSubcategories } from "@/modules/catalog/storefront-categories.service";
import { storefrontLocalizedText } from "@/modules/catalog/storefront-product.shared";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";
import Link from "next/link";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  if (locale === "en") {
    return {
      title: "Categories",
      description:
        "Explore Global Computers USA product categories and subcategories.",
      alternates: { canonical: "/categories" },
    };
  }
  return {
    title: "Categorías",
    description:
      "Explora las categorías y subcategorías de productos de Global Computers USA.",
    alternates: { canonical: "/categories" },
  };
}


export default async function CategoriasPage() {
  const locale = await getServerLocale();
  const categories = await getStorefrontCategoriesWithSubcategories();

  return (
    <main className="min-h-[60vh] bg-gradient-to-b from-muted/25 to-background">
      <div className="gc-m-unstick sticky top-[calc(var(--site-header-height)+var(--site-back-band-height))] z-30 h-[var(--site-crumb-bar-height)] bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
          <MarketingBreadcrumb
            items={[
              { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
              { label: <LocalizedText es="Categorías" en="Categories" /> },
            ]}
            className={inter.className}
          />
        </div>
      </div>
      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 pb-3 sm:px-6 md:pb-4 lg:px-8">
          <div className="mt-2">
            <HomeSectionHeading
              headingLevel="h1"
              className="max-w-none"
              align="left"
              title={<LocalizedText es="Categorías" en="Categories" />}
              description={
                <LocalizedText
                  es="Cada categoría incluye sus subcategorías cuando existen."
                  en="Each category includes its subcategories when available."
                />
              }
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
              descriptionClassName={`${inter.className} mt-1 w-full max-w-none text-[15px] font-normal text-muted-foreground sm:text-base`}
            />
          </div>
        </div>
      </div>

      <div className="mx-auto mt-6 max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
        {categories.length === 0 ? (
          <p className={`${inter.className} text-muted-foreground`}>
            <LocalizedText
              es="No hay categorías disponibles por el momento."
              en="No categories are available right now."
            />
          </p>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((cat) => (
              <article
                key={cat.id}
                className="rounded-2xl border border-border/50 bg-card p-6 shadow-sm"
              >
                <h2 className="font-display text-lg font-semibold text-foreground">
                  <Link
                    href={`/catalog/${cat.slug}`}
                    className="transition hover:text-primary"
                  >
                    {storefrontLocalizedText(locale, cat.name, cat.nameEn)}
                  </Link>
                </h2>
                {cat.subcategories.length > 0 ? (
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {cat.subcategories.map((sub) => (
                      <li key={sub.id}>
                        <Link
                          href={`/catalog/${cat.slug}/${sub.slug}`}
                          className={`inline-flex rounded-full border border-border/60 bg-muted/50 px-3 py-1 text-sm text-foreground transition hover:border-primary/40 hover:bg-primary/5 ${inter.className}`}
                        >
                          {storefrontLocalizedText(locale, sub.name, sub.nameEn)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p
                    className={`${inter.className} mt-3 text-sm text-muted-foreground`}
                  >
                    <LocalizedText
                      es="Sin subcategorías."
                      en="No subcategories."
                    />
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
