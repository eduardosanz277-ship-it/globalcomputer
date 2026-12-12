import type { Metadata } from "next";
import { getServerLocale } from "@/lib/i18n/server-locale";
import type { Locale } from "@/components/i18n/translations";
import Link from "next/link";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { LocalizedContent } from "@/components/i18n/LocalizedContent";

export async function generateMetadata(): Promise<Metadata> {
  return buildMetadataForLocale(await getServerLocale());
}

/**
 * Metadatos parametrizados por idioma: el árbol público cacheable
 * `(pub)` (proyecto de caché de borde, Etapa 3, 2026-12-12) los genera
 * con el idioma del segmento `[locale]` sin leer cookies. El cuerpo de
 * la página no usa el idioma del servidor (va por LocalizedText).
 */
export function buildMetadataForLocale(locale: Locale): Metadata {
  const en = locale === "en";
  return {
    title: en ? "Accessibility" : "Accesibilidad",
    description: en
      ? "Our commitment to web accessibility at Global Computers USA and how to report an access barrier."
      : "Nuestro compromiso con la accesibilidad web en Global Computers USA y cómo reportar una barrera de acceso.",
    alternates: { canonical: "/accessibility" },
  };
}

const SALES_EMAIL = "globalcomputerusasales@gmail.com";

export default function AccessibilityPage() {
  return (
    <main className="min-h-[60vh] bg-gradient-to-b from-muted/30 via-background to-background">
      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
          <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            <LocalizedText es="Accesibilidad" en="Accessibility" />
          </h1>
          <p className="mt-4 text-base text-foreground/70 max-w-2xl">
            <LocalizedText
              es="Queremos que todas las personas puedan navegar, informarse y comprar en nuestro sitio."
              en="We want everyone to be able to browse, learn, and shop on our site."
            />
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="space-y-10 [&_section]:scroll-mt-20">
          <section id="commitment">
            <h2 className="text-xl font-semibold text-foreground mb-3">
              1.{" "}
              <LocalizedText
                es="Nuestro compromiso"
                en="Our commitment"
              />
            </h2>
            <div className="text-foreground/75 space-y-3 leading-relaxed">
              <LocalizedContent
                es={
                  <>
                    <p>
                      Nos esforzamos por que www.globalcomputersusa.com se
                      ajuste a las Pautas de Accesibilidad para el Contenido
                      Web (WCAG) 2.1 nivel AA. Entre las medidas que
                      aplicamos están:
                    </p>
                    <ul className="list-disc pl-6 space-y-1 mt-2">
                      <li>
                        Navegación completa por teclado, con foco visible y
                        un enlace para saltar al contenido principal.
                      </li>
                      <li>
                        Textos alternativos en las imágenes de productos y
                        etiquetas en los controles e iconos.
                      </li>
                      <li>
                        Cuidado del contraste de los textos y de la
                        estructura de encabezados.
                      </li>
                      <li>
                        Selector de idioma propio (español e inglés) en todo
                        el sitio.
                      </li>
                    </ul>
                  </>
                }
                en={
                  <>
                    <p>
                      We strive for www.globalcomputersusa.com to conform to
                      the Web Content Accessibility Guidelines (WCAG) 2.1
                      level AA. Measures we apply include:
                    </p>
                    <ul className="list-disc pl-6 space-y-1 mt-2">
                      <li>
                        Full keyboard navigation, with a visible focus
                        indicator and a skip link to the main content.
                      </li>
                      <li>
                        Alternative text on product images and labels on
                        controls and icons.
                      </li>
                      <li>
                        Care with text contrast and heading structure.
                      </li>
                      <li>
                        Our own language selector (Spanish and English)
                        across the whole site.
                      </li>
                    </ul>
                  </>
                }
              />
            </div>
          </section>

          <section id="ongoing-work">
            <h2 className="text-xl font-semibold text-foreground mb-3">
              2.{" "}
              <LocalizedText
                es="Mejora continua"
                en="Ongoing improvement"
              />
            </h2>
            <div className="text-foreground/75 space-y-3 leading-relaxed">
              <LocalizedContent
                es={
                  <p>
                    La accesibilidad es un trabajo continuo y revisamos el
                    sitio de forma periódica. Parte del contenido proviene de
                    los fabricantes, como fichas técnicas y documentos en
                    PDF, y es posible que no todo ese material cumpla el
                    mismo nivel de accesibilidad. Si necesitas alguno de esos
                    documentos en otro formato, pídenoslo y te lo
                    facilitaremos.
                  </p>
                }
                en={
                  <p>
                    Accessibility is ongoing work, and we review the site
                    regularly. Some content comes from manufacturers, such as
                    datasheets and PDF documents, and not all of that
                    material may meet the same level of accessibility. If you
                    need any of those documents in another format, ask us and
                    we will provide it.
                  </p>
                }
              />
            </div>
          </section>

          <section id="report">
            <h2 className="text-xl font-semibold text-foreground mb-3">
              3.{" "}
              <LocalizedText
                es="Reporta una barrera de acceso"
                en="Report an access barrier"
              />
            </h2>
            <div className="text-foreground/75 space-y-3 leading-relaxed">
              <LocalizedContent
                es={
                  <p>
                    Si encuentras una barrera de accesibilidad en el sitio,
                    escríbenos a{" "}
                    <a
                      href={`mailto:${SALES_EMAIL}`}
                      className="underline underline-offset-4 hover:text-foreground transition-colors"
                    >
                      {SALES_EMAIL}
                    </a>{" "}
                    o llama al +1 (786) 395-1076 indicando la página y el
                    problema. Te responderemos y te ofreceremos una vía
                    alternativa para acceder al contenido o completar tu
                    compra, por teléfono o por correo.
                  </p>
                }
                en={
                  <p>
                    If you encounter an accessibility barrier on the site,
                    email us at{" "}
                    <a
                      href={`mailto:${SALES_EMAIL}`}
                      className="underline underline-offset-4 hover:text-foreground transition-colors"
                    >
                      {SALES_EMAIL}
                    </a>{" "}
                    or call +1 (786) 395-1076 and tell us the page and the
                    problem. We will respond and offer you an alternative way
                    to access the content or complete your purchase, by phone
                    or by email.
                  </p>
                }
              />
            </div>
          </section>
        </div>

        <div className="mt-14 flex flex-wrap items-center gap-4 border-t border-border/60 pt-8">
          <Link
            href="/"
            className="text-sm text-foreground/70 hover:text-foreground transition-colors"
          >
            ← <LocalizedText es="Volver al inicio" en="Back to home" />
          </Link>
        </div>
      </div>
    </main>
  );
}
