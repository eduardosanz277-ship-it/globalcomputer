import { inter } from "@/lib/fonts/inter";
import type { Metadata } from "next";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { ContactPageClient } from "@/components/site/ContactPageClient";
import { getPublicSiteContact } from "@/lib/site-contact.server";
import {
  getContactServiceOption,
  type ContactServiceValue,
} from "@/modules/site/contact-requests.schema";


export const metadata: Metadata = {
  alternates: { canonical: "/contact" },
};

type Props = {
  searchParams: Promise<{ subject?: string; service?: string }>;
};

export default async function ContactPage({ searchParams }: Props) {
  const { subject, service } = await Promise.resolve(searchParams);
  const contact = await getPublicSiteContact();
  // Servicio precargado (p. ej. desde el bloque «¿Lo quieres instalado?»
  // de una ficha): solo se aceptan los valores del selector del
  // formulario; cualquier otro valor se ignora.
  const initialService: ContactServiceValue | undefined =
    getContactServiceOption(service)?.value;

  return (
    <main className="relative min-h-[60vh] bg-gradient-to-b from-muted/30 via-background to-background overflow-x-hidden">
      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 md:pt-6 md:pb-4 lg:px-8">
          <MarketingBreadcrumb
            items={[
              { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
              { label: <LocalizedText es="Contacto" en="Contact" /> },
            ]}
            className={inter.className}
          />
          <div className="mt-4">
            <HomeSectionHeading
              align="left"
              title={<LocalizedText es="Contáctanos" en="Contact us" />}
              description={
                <LocalizedText
                  es="Nuestro equipo te ayuda con asesoría, instalación y soporte técnico para sistemas de seguridad."
                  en="Our team helps you with advisory, installation, and technical support for security systems."
                />
              }
              className="max-w-none"
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
              descriptionClassName={`${inter.className} mt-1 max-w-none text-[15px] font-normal text-muted-foreground sm:text-base`}
            />
          </div>
        </div>
      </div>
      <div className="mx-auto mt-6 max-w-7xl px-4 sm:px-6 lg:px-8">
        <ContactPageClient
          contact={contact}
          initialSubject={subject?.trim() ?? ""}
          initialService={initialService}
        />
      </div>
    </main>
  );
}
