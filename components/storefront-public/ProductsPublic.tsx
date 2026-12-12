/**
 * Listado general `/products` del árbol público cacheable (proyecto de
 * caché de borde, 2026-12-12). Gemelo de `app/(main)/products/page.tsx`:
 * mismo servicio de catálogo y mismo componente de presentación
 * (`SearchResultsPage`), con tier «client», idioma del segmento y el
 * resultado saneado (`toPublicCatalogPageData`) para que el artefacto
 * cacheado no contenga precios de compañía ni en el HTML ni en el
 * payload RSC. La búsqueda (`?q=`) nunca llega aquí: el proxy la deja
 * en el árbol dinámico, así que `query` es siempre "".
 */
import type { Metadata } from "next";
import { SearchResultsPage } from "@/components/store/SearchResultsPage";
import type { Locale } from "@/components/i18n/translations";
import { loadStorefrontCatalogPage } from "@/modules/catalog/storefront-catalog.service";
import { toPublicCatalogPageData } from "@/lib/storefront-public";
import { pubPageSearchParams } from "./utils";

export function productsMetadata(locale: Locale): Metadata {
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

export async function PublicProductsPage({
  locale,
  page,
}: {
  locale: Locale;
  page: number;
}) {
  const catalog = await loadStorefrontCatalogPage(
    { kind: "all" },
    pubPageSearchParams(page),
    "client",
    locale,
  );

  return (
    <SearchResultsPage
      catalog={toPublicCatalogPageData(catalog)}
      priceTier="client"
      query=""
      locale={locale}
      staticQueryString={page > 1 ? `page=${page}` : ""}
    />
  );
}
