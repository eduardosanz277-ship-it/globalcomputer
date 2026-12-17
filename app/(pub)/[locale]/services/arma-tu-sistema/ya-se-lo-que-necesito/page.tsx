/**
 * Ruta del escaparate público cacheable: envoltorio fino sobre el
 * componente gemelo de `components/storefront-public/`. ISR con
 * revalidate=300; el idioma llega por segmento (lo fija el proxy).
 *
 * Vía «Ya sé lo que necesito» (Jose, 2026-12-16): segunda vía de
 * «Arma tu sistema» para quien conoce las referencias.
 */
export const revalidate = 300;

export function generateStaticParams() {
  return [];
}

import type { Metadata } from "next";
import {
  SelfBuildPublic,
  pubSelfBuildMetadata,
} from "@/components/storefront-public/ContentPublic";
import { pubLocaleOr404 } from "@/components/storefront-public/utils";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return pubSelfBuildMetadata(pubLocaleOr404(locale));
}

export default async function Page({ params }: Props) {
  await params;
  return <SelfBuildPublic />;
}
