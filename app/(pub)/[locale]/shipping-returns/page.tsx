/**
 * Ruta del escaparate público cacheable (proyecto de caché de borde,
 * Etapa 3, 2026-12-12): envoltorio fino sobre el componente gemelo de
 * `components/storefront-public/`. ISR con revalidate=300; el idioma
 * llega por segmento (lo fija el proxy al reescribir), la URL pública
 * no cambia.
 */
export const revalidate = 300;

/**
 * Opt-in a generación ISR bajo demanda (ver la nota completa en
 * `[locale]/products/page.tsx`): sin esta función el segmento dinámico
 * se renderiza dinámico en cada petición aunque haya `revalidate`.
 */
export function generateStaticParams() {
  return [];
}

import type { Metadata } from "next";
import MainPage, {
  buildMetadataForLocale,
} from "@/app/(main)/shipping-returns/page";
import { pubLocaleOr404 } from "@/components/storefront-public/utils";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return buildMetadataForLocale(pubLocaleOr404(locale));
}

/**
 * El cuerpo de la página legal de `(main)` no lee cookies ni el idioma
 * del servidor (todo su texto va por `LocalizedText`/`LocalizedContent`
 * con el idioma del layout, que en este árbol sale del segmento): se
 * reutiliza tal cual y solo cambian los metadatos.
 */
export default function Page() {
  return <MainPage />;
}
