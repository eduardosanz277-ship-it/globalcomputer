import { inter } from "@/lib/fonts/inter";
import type { Metadata } from "next";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { BuildSystemWizard } from "@/components/services/BuildSystemWizard";
import { BuildSystemPathChoice } from "@/components/services/BuildSystemPathChoice";
import { ServiceProcessSection } from "@/components/services/ServiceProcessSection";
import { getPublicSiteContact } from "@/lib/site-contact.server";
import { getServerLocale } from "@/lib/i18n/server-locale";

/**
 * Cotizador guiado «Arma tu sistema» (fase de mejora de Servicios,
 * 2026-12-16). Gemela dinámica de la ruta cacheable de `(pub)`; el
 * segmento estático tiene prioridad sobre `[serviceSlug]`.
 */
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const en = locale === "en";
  return {
    title: en ? "Build your system" : "Arma tu sistema",
    description: en
      ? "Answer a few quick questions and get a free on-site estimate for your alarm, camera or access control system in Florida."
      : "Responde unas preguntas rápidas y recibe un estimado en sitio gratis para tu sistema de alarmas, cámaras o control de acceso en Florida.",
    alternates: { canonical: "/services/arma-tu-sistema" },
  };
}

export default async function BuildSystemPage() {
  const contact = await getPublicSiteContact();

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
                <LocalizedText es="Arma tu sistema" en="Build your system" />
              }
              description={
                <LocalizedText
                  es="Cuéntanos qué quieres proteger y cómo es tu espacio. Con tus respuestas preparamos tu estimado en sitio, gratis y sin compromiso."
                  en="Tell us what you want to protect and what your space is like. With your answers we prepare your on-site estimate, free and with no obligation."
                />
              }
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
              descriptionClassName={`${inter.className} mt-1 w-full max-w-none text-[15px] font-normal text-muted-foreground sm:text-base`}
            />
          </div>
        </div>
      </div>
      {/* Las dos vías (Jose, 2026-12-16 21:54): la prominente es el
          asistente guiado; la de referencias queda secundaria. */}
      <div className="mx-auto mt-6 max-w-5xl px-4 sm:px-6 lg:px-8">
        <BuildSystemPathChoice />
      </div>
      <div
        id="asistente-guiado"
        className="mx-auto mt-6 max-w-3xl scroll-mt-24 px-4 pb-4 sm:px-6 lg:px-8"
      >
        <BuildSystemWizard
          phoneDisplay={contact.phoneDisplay}
          phoneTel={contact.phoneTel}
        />
      </div>
      <div className="mx-auto max-w-7xl pb-12 lg:px-8">
        <ServiceProcessSection />
      </div>
    </main>
  );
}
