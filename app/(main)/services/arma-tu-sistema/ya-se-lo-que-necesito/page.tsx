import { inter } from "@/lib/fonts/inter";
import type { Metadata } from "next";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { SelfBuildConfigurator } from "@/components/services/SelfBuildConfigurator";
import { getServerLocale } from "@/lib/i18n/server-locale";

/**
 * Vía «Ya sé lo que necesito» (Jose, 2026-12-16): segunda vía de
 * «Arma tu sistema» para quien conoce las referencias de los
 * equipos. Gemela dinámica de la ruta cacheable de `(pub)`.
 */
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const en = locale === "en";
  return {
    title: en
      ? "I know what I need: build by references"
      : "Ya sé lo que necesito: arma por referencias",
    description: en
      ? "If you know the model references, build your camera, alarm or access control system with real catalog products, live prices and an installation quote."
      : "Si conoces las referencias de los modelos, arma tu sistema de cámaras, alarmas o control de acceso con productos reales del catálogo, precio en vivo y cotización de instalación.",
    alternates: {
      canonical: "/services/arma-tu-sistema/ya-se-lo-que-necesito",
    },
  };
}

export default function SelfBuildPage() {
  return (
    <main className="min-h-[60vh] bg-gradient-to-b from-muted/25 to-background">
      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 md:pt-6 md:pb-4 lg:px-8">
          <MarketingBreadcrumb
            items={[
              { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
              {
                label: <LocalizedText es="Servicios" en="Services" />,
                href: "/services",
              },
              {
                label: (
                  <LocalizedText es="Arma tu sistema" en="Build your system" />
                ),
                href: "/services/arma-tu-sistema",
              },
              {
                label: (
                  <LocalizedText
                    es="Ya sé lo que necesito"
                    en="I know what I need"
                  />
                ),
              },
            ]}
            className={inter.className}
          />
          <div className="mt-4">
            <HomeSectionHeading
              headingLevel="h1"
              className="max-w-none"
              align="left"
              title={
                <LocalizedText
                  es="Arma tu sistema por referencias"
                  en="Build your system by references"
                />
              }
              description={
                <LocalizedText
                  es="Busca cada equipo por su referencia o modelo, agrégalo con su cantidad y mira el precio en vivo. Al final compras solo los equipos o nos pides la cotización de la instalación."
                  en="Look up each piece of equipment by its reference or model, add it with its quantity and watch the live price. At the end, buy just the equipment or ask us for the installation quote."
                />
              }
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
              descriptionClassName={`${inter.className} mt-1 w-full max-w-none text-[15px] font-normal text-muted-foreground sm:text-base`}
            />
          </div>
        </div>
      </div>
      <div className="mx-auto mt-6 max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
        <SelfBuildConfigurator />
      </div>
    </main>
  );
}
