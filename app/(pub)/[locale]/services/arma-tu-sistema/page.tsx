/**
 * Ruta del escaparate público cacheable (proyecto de caché de borde,
 * Etapa 3, 2026-12-12): envoltorio fino sobre el componente gemelo de
 * `components/storefront-public/`. ISR con revalidate=300; el idioma
 * llega por segmento (lo fija el proxy al reescribir), la URL pública
 * no cambia.
 *
 * Página nueva de la fase de mejora de Servicios (2026-12-16):
 * cotizador guiado «Arma tu sistema». El segmento estático tiene
 * prioridad sobre `[serviceSlug]`, así que no choca con el detalle de
 * servicio.
 */
export const revalidate = 300;

export function generateStaticParams() {
  return [];
}

import type { Metadata } from "next";
import {
  BuildSystemPublic,
  pubBuildSystemMetadata,
} from "@/components/storefront-public/ContentPublic";
import { pubLocaleOr404 } from "@/components/storefront-public/utils";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return pubBuildSystemMetadata(pubLocaleOr404(locale));
}

export default async function Page({ params }: Props) {
  await params;
  return <BuildSystemPublic />;
}
