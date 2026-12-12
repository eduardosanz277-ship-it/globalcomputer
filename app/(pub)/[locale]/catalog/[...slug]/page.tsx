/**
 * Ruta del escaparate público cacheable (proyecto de caché de borde,
 * 2026-12-12): envoltorio fino sobre el componente gemelo de
 * `components/storefront-public/`. ISR con revalidate=300; el idioma y
 * la página llegan por segmento (los fija el proxy al reescribir), la
 * URL pública no cambia.
 */
export const revalidate = 300;

/**
 * Opt-in a generación ISR bajo demanda (ver la nota completa en
 * `[locale]/products/page.tsx`): sin esta función el segmento dinámico
 * se renderiza dinámico en cada petición aunque haya `revalidate`, y
 * devolver params reales prerenderizaría en build, donde el prerender
 * choca con el `useSearchParams()` de los componentes de listado.
 */
export function generateStaticParams() {
  return [];
}

import type { Metadata } from "next";
import { PublicCatalogPage, catalogMetadata } from "@/components/storefront-public/CatalogPublic";
import { pubLocaleOr404, splitPubCatalogSlug } from "@/components/storefront-public/utils";

type Props = { params: Promise<{ locale: string; slug: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const { slugPath } = splitPubCatalogSlug(slug ?? []);
  return catalogMetadata(pubLocaleOr404(locale), slugPath);
}

export default async function Page({ params }: Props) {
  const { locale, slug } = await params;
  const { slugPath, page } = splitPubCatalogSlug(slug ?? []);
  return (
    <PublicCatalogPage
      locale={pubLocaleOr404(locale)}
      segments={slugPath}
      page={page}
    />
  );
}
