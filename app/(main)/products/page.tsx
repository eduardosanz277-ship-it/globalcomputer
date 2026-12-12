import type { Metadata } from "next";
import { SearchResultsPage } from "@/components/store/SearchResultsPage";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { loadStorefrontCatalogPage } from "@/modules/catalog/storefront-catalog.service";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  if (locale === "en") {
    return {
      title: "All products",
      description:
        "Full catalog: cameras, recorders, kits, and accessories available in the store.",
      alternates: { canonical: "/products" },
    };
  }
  return {
    title: "Todos los productos",
    description:
      "Catálogo completo: cámaras, grabadoras, kits y accesorios disponibles en la tienda.",
    alternates: { canonical: "/products" },
  };
}

type ProductsPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function firstSearchParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function ProductosPage({ searchParams }: ProductsPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const query = firstSearchParam(resolvedSearchParams.q).trim();
  const [user, locale] = await Promise.all([
    getCurrentUserService(),
    getServerLocale(),
  ]);
  const priceTier = resolveStorefrontPriceTier(user?.role);
  const catalog = await loadStorefrontCatalogPage(
    { kind: "all" },
    resolvedSearchParams,
    priceTier,
    locale,
  );

  return (
    <SearchResultsPage
      catalog={catalog}
      priceTier={priceTier}
      query={query}
      locale={locale}
    />
  );
}
