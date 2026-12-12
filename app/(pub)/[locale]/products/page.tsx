/**
 * Ruta del escaparate público cacheable (proyecto de caché de borde,
 * 2026-12-12): envoltorio fino sobre el componente gemelo de
 * `components/storefront-public/`. ISR con revalidate=300; el idioma y
 * la página llegan por segmento (los fija el proxy al reescribir), la
 * URL pública no cambia.
 */
export const revalidate = 300;

/**
 * Opt-in a generación ISR bajo demanda: sin `generateStaticParams` el
 * segmento dinámico `[locale]` se renderiza dinámico en cada petición
 * aunque haya `revalidate`. Devuelve [] a propósito: ningún param se
 * prerenderiza en build (el prerender de build choca con el
 * `useSearchParams()` de los componentes de listado); cada variante se
 * genera en su primera visita y queda cacheada.
 */
export function generateStaticParams() {
  return [];
}

import type { Metadata } from "next";
import { PublicProductsPage, productsMetadata } from "@/components/storefront-public/ProductsPublic";
import { pubLocaleOr404 } from "@/components/storefront-public/utils";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return productsMetadata(pubLocaleOr404(locale));
}

export default async function Page({ params }: Props) {
  const { locale } = await params;
  return <PublicProductsPage locale={pubLocaleOr404(locale)} page={1} />;
}
