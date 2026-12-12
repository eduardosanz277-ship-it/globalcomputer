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
    title: en ? "Warranty" : "Garantía",
    description: en
      ? "How product warranty works at Global Computers USA and how to start a claim."
      : "Cómo funciona la garantía de los productos de Global Computers USA y cómo iniciar un reclamo.",
    alternates: { canonical: "/warranty" },
  };
}

const SALES_EMAIL = "globalcomputerusasales@gmail.com";

function SalesEmailLink() {
  return (
    <a
      href={`mailto:${SALES_EMAIL}`}
      className="underline underline-offset-4 hover:text-foreground transition-colors"
    >
      {SALES_EMAIL}
    </a>
  );
}

export default function WarrantyPage() {
  return (
    <main className="min-h-[60vh] bg-gradient-to-b from-muted/30 via-background to-background">
      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
          <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            <LocalizedText es="Garantía" en="Warranty" />
          </h1>
          <p className="mt-4 text-base text-foreground/70 max-w-2xl">
            <LocalizedText
              es="Todos los productos que vendemos cuentan con la garantía de su fabricante. Durante el primer mes desde la recepción, la devolución y el reclamo se gestionan con nosotros; pasado ese mes, la garantía se gestiona directamente con el fabricante."
              en="Every product we sell is covered by its manufacturer's warranty. During the first month after receipt, returns and claims are handled with us; after that month, the warranty is handled directly with the manufacturer."
            />
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="space-y-10 [&_section]:scroll-mt-20">
          <section id="manufacturer-warranty">
            <h2 className="text-xl font-semibold text-foreground mb-3">
              1.{" "}
              <LocalizedText
                es="Garantía del fabricante"
                en="Manufacturer warranty"
              />
            </h2>
            <div className="text-foreground/75 space-y-3 leading-relaxed">
              <LocalizedContent
                es={
                  <p>
                    Cada producto está cubierto por la garantía de su
                    fabricante. La cobertura y la duración son las que cada
                    fabricante establece para ese modelo y constan en la
                    documentación del producto. Si necesitas el detalle de la
                    garantía de un modelo concreto antes de comprar,
                    escríbenos y te lo confirmamos.
                  </p>
                }
                en={
                  <p>
                    Each product is covered by its manufacturer's warranty.
                    Coverage and duration are those set by each manufacturer
                    for that model and stated in the product documentation.
                    If you need the warranty details of a specific model
                    before buying, write to us and we will confirm them.
                  </p>
                }
              />
            </div>
          </section>

          <section id="how-to-claim">
            <h2 className="text-xl font-semibold text-foreground mb-3">
              2.{" "}
              <LocalizedText
                es="Cómo iniciar un reclamo"
                en="How to start a claim"
              />
            </h2>
            <div className="text-foreground/75 space-y-3 leading-relaxed">
              <LocalizedContent
                es={
                  <>
                    <p>
                      Dentro del primer mes desde la recepción de tu pedido,
                      escríbenos a <SalesEmailLink /> con tu número de
                      pedido, el producto y una descripción de la falla.
                      Cuando sea posible, incluye fotografías o video del
                      problema para agilizar la revisión.
                    </p>
                    <p className="mt-3">
                      Te ayudaremos a gestionar el reclamo con el fabricante
                      y a coordinar la solución que corresponda según el
                      caso, la garantía y la legislación aplicable:
                      reparación, reemplazo o reembolso.
                    </p>
                    <p className="mt-3">
                      Antes de enviar cualquier equipo, contáctanos para
                      recibir las instrucciones de envío.
                    </p>
                    <p className="mt-3">
                      Pasado el primer mes desde la recepción, la garantía
                      se gestiona directamente con el fabricante: contacta
                      al fabricante del producto para iniciar tu reclamo de
                      garantía.
                    </p>
                  </>
                }
                en={
                  <>
                    <p>
                      Within the first month after you receive your order,
                      email us at <SalesEmailLink /> with your order number,
                      the product, and a description of the failure. When
                      possible, include photos or video of the problem to
                      speed up the review.
                    </p>
                    <p className="mt-3">
                      We will help you process the claim with the
                      manufacturer and arrange the appropriate solution for
                      the case, the warranty, and applicable law: repair,
                      replacement, or refund.
                    </p>
                    <p className="mt-3">
                      Before sending any equipment, contact us for shipping
                      instructions.
                    </p>
                    <p className="mt-3">
                      After the first month from receipt, the warranty is
                      handled directly with the manufacturer: contact the
                      product's manufacturer to start your warranty claim.
                    </p>
                  </>
                }
              />
            </div>
          </section>

          <section id="damaged-defective">
            <h2 className="text-xl font-semibold text-foreground mb-3">
              3.{" "}
              <LocalizedText
                es="Artículos dañados, defectuosos o incorrectos"
                en="Damaged, defective, or incorrect items"
              />
            </h2>
            <div className="text-foreground/75 space-y-3 leading-relaxed">
              <LocalizedContent
                es={
                  <p>
                    Si un artículo llega dañado, presenta un defecto o no
                    corresponde a lo que compraste, el proceso y los plazos
                    son los de nuestra página de{" "}
                    <Link
                      href="/shipping-returns"
                      className="underline underline-offset-4 hover:text-foreground transition-colors"
                    >
                      Envíos y devoluciones
                    </Link>
                    . Si confirmamos que enviamos un artículo incorrecto o
                    que el producto llegó dañado o defectuoso, cubriremos los
                    costos razonables del envío de devolución. Si el equipo
                    ya fue instalado y presenta una falla, la instalación o
                    el uso no excluyen por sí solos una reclamación válida
                    por defecto.
                  </p>
                }
                en={
                  <p>
                    If an item arrives damaged, is defective, or is not what
                    you purchased, the process and timeframes are those on
                    our{" "}
                    <Link
                      href="/shipping-returns"
                      className="underline underline-offset-4 hover:text-foreground transition-colors"
                    >
                      Shipping and returns
                    </Link>{" "}
                    page. If we confirm that we sent the wrong item or that
                    the product arrived damaged or defective, we will cover
                    reasonable return shipping costs. If the equipment has
                    already been installed and it fails, installation or use
                    does not by itself exclude a valid defect claim.
                  </p>
                }
              />
            </div>
          </section>

          <section id="consumer-rights">
            <h2 className="text-xl font-semibold text-foreground mb-3">
              4.{" "}
              <LocalizedText
                es="Derechos del consumidor"
                en="Consumer rights"
              />
            </h2>
            <div className="text-foreground/75 space-y-3 leading-relaxed">
              <LocalizedContent
                es={
                  <p>
                    Esta página no limita los derechos ni las garantías que
                    correspondan al consumidor conforme a la legislación
                    aplicable, incluidas las garantías que no puedan
                    excluirse por ley. Si alguna indicación entra en
                    conflicto con una obligación legal, prevalecerá dicha
                    obligación.
                  </p>
                }
                en={
                  <p>
                    This page does not limit the rights or warranties that
                    apply to the consumer under applicable law, including
                    warranties that cannot be excluded by law. If any
                    statement conflicts with a legal obligation, that
                    obligation prevails.
                  </p>
                }
              />
            </div>
          </section>

          <section id="contact">
            <h2 className="text-xl font-semibold text-foreground mb-3">
              5. <LocalizedText es="Contacto" en="Contact" />
            </h2>
            <div className="text-foreground/75 space-y-3 leading-relaxed">
              <LocalizedContent
                es={
                  <p>
                    Para preguntas sobre una garantía o un reclamo,
                    escríbenos a <SalesEmailLink /> o llama al +1 (786)
                    395-1076.
                  </p>
                }
                en={
                  <p>
                    For questions about a warranty or a claim, email us at{" "}
                    <SalesEmailLink /> or call +1 (786) 395-1076.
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
