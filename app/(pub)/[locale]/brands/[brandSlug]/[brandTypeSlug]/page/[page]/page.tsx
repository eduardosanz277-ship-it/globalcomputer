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
import { PublicBrandTypePage, brandTypeMetadata } from "@/components/storefront-public/BrandTypePublic";
import { pubLocaleOr404, pubPageOr404 } from "@/components/storefront-public/utils";

type Props = {
  params: Promise<{
    locale: string;
    brandSlug: string;
    brandTypeSlug: string;
    page: string;
  }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, brandSlug, brandTypeSlug } = await params;
  return brandTypeMetadata(pubLocaleOr404(locale), brandSlug, brandTypeSlug);
}

export default async function Page({ params }: Props) {
  const { locale, brandSlug, brandTypeSlug, page } = await params;
  return (
    <PublicBrandTypePage
      locale={pubLocaleOr404(locale)}
      brandSlug={brandSlug}
      brandTypeSlug={brandTypeSlug}
      page={pubPageOr404(page)}
    />
  );
}
