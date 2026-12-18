/**
 * Páginas de contenido del árbol PÚBLICO cacheable `(pub)` (proyecto de
 * caché de borde, Etapa 3, 2026-12-12): categorías, servicios, detalle
 * de servicio y contacto.
 *
 * Gemelas de sus páginas de `app/(main)`: mismo JSX y mismos datos; las
 * diferencias son las del diseño (§3): el idioma llega por prop desde
 * el segmento `[locale]` en vez de `getServerLocale()` (cookies), y la
 * página de contacto cacheada no lee `searchParams` (las URLs con
 * `?subject=`/`?service=` no las clasifica el proxy: van al dinámico).
 * Ninguna de estas páginas maneja precios.
 */
import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import type { Locale } from "@/components/i18n/translations";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { ServiceCardLink } from "@/components/marketing/ServiceCardLink";
import { ServicesListingAdvisorCta } from "@/components/marketing/ServicesListingAdvisorCta";
import { ServicePoliciesBlock } from "@/components/marketing/ServicePoliciesBlock";
import {
  resolvePrimaryServiceImage,
  type ServiceRow,
} from "@/components/marketing/service-card-shared";
import { BuildSystemCta } from "@/components/services/BuildSystemCta";
import { BuildSystemWizard } from "@/components/services/BuildSystemWizard";
import { BuildSystemPathChoice } from "@/components/services/BuildSystemPathChoice";
import { SelfBuildConfigurator } from "@/components/services/SelfBuildConfigurator";
import { ServiceAdvisorCta } from "@/components/services/ServiceAdvisorCta";
import { ServiceDescriptionContent } from "@/components/services/ServiceDescriptionContent";
import { ServiceEstimateForm } from "@/components/services/ServiceEstimateForm";
import { ServiceHeroActions } from "@/components/services/ServiceHeroActions";
import { ServiceStickyBar } from "@/components/services/ServiceStickyBar";
import { ServiceHeroBanner } from "@/components/services/ServiceHeroBanner";
import { ServiceMainPhoto } from "@/components/services/ServiceMainPhoto";
import { ServiceOtherServicesSection } from "@/components/services/ServiceOtherServicesSection";
import { ServiceProcessSection } from "@/components/services/ServiceProcessSection";
import {
  serviceValueForSlug,
  wizardHrefForSlug,
} from "@/components/services/service-lead";
import { ContactPageClient } from "@/components/site/ContactPageClient";
import { assertRemoteOk } from "@/lib/errors/rsc-network-error";
import { getPublicSiteContact } from "@/lib/site-contact.server";
import { breadcrumbJsonLd, serviceJsonLd, socialMetadata } from "@/lib/seo";
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import { getStorefrontCategoriesWithSubcategories } from "@/modules/catalog/storefront-categories.service";
import {
  getServiceBySlugOrId,
  listStorefrontServiceCards,
} from "@/modules/catalog/storefront-services.service";
import { storefrontLocalizedText } from "@/modules/catalog/storefront-product.shared";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { JsonLd } from "@/components/seo/JsonLd";

/* ------------------------------ Categorías ------------------------------ */

export function pubCategoriesMetadata(locale: Locale): Metadata {
  if (locale === "en") {
    return {
      title: "Categories",
      description:
        "Explore Global Computers USA product categories and subcategories.",
      alternates: { canonical: "/categories" },
    };
  }
  return {
    title: "Categorías",
    description:
      "Explora las categorías y subcategorías de productos de Global Computers USA.",
    alternates: { canonical: "/categories" },
  };
}

export async function CategoriesPublic({ locale }: { locale: Locale }) {
  const categories = await getStorefrontCategoriesWithSubcategories();

  return (
    <main className="min-h-[60vh] bg-gradient-to-b from-muted/25 to-background">
      <div className="gc-m-unstick sticky top-[calc(var(--site-header-height)+var(--site-back-band-height))] z-30 h-[var(--site-crumb-bar-height)] bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
          <MarketingBreadcrumb
            items={[
              { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
              { label: <LocalizedText es="Categorías" en="Categories" /> },
            ]}
            className={inter.className}
          />
        </div>
      </div>
      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 pb-3 sm:px-6 md:pb-4 lg:px-8">
          <div className="mt-2">
            <HomeSectionHeading
              headingLevel="h1"
              className="max-w-none"
              align="left"
              title={<LocalizedText es="Categorías" en="Categories" />}
              description={
                <LocalizedText
                  es="Cada categoría incluye sus subcategorías cuando existen."
                  en="Each category includes its subcategories when available."
                />
              }
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
              descriptionClassName={`${inter.className} mt-1 w-full max-w-none text-[15px] font-normal text-muted-foreground sm:text-base`}
            />
          </div>
        </div>
      </div>

      <div className="mx-auto mt-6 max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
        {categories.length === 0 ? (
          <p className={`${inter.className} text-muted-foreground`}>
            <LocalizedText
              es="No hay categorías disponibles por el momento."
              en="No categories are available right now."
            />
          </p>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((cat) => (
              <article
                key={cat.id}
                className="rounded-2xl border border-border/50 bg-card p-6 shadow-sm"
              >
                <h2 className="font-display text-lg font-semibold text-foreground">
                  <Link
                    href={`/catalog/${cat.slug}`}
                    className="transition hover:text-primary"
                  >
                    {storefrontLocalizedText(locale, cat.name, cat.nameEn)}
                  </Link>
                </h2>
                {cat.subcategories.length > 0 ? (
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {cat.subcategories.map((sub) => (
                      <li key={sub.id}>
                        <Link
                          href={`/catalog/${cat.slug}/${sub.slug}`}
                          className={`inline-flex rounded-full border border-border/60 bg-muted/50 px-3 py-1 text-sm text-foreground transition hover:border-primary/40 hover:bg-primary/5 ${inter.className}`}
                        >
                          {storefrontLocalizedText(locale, sub.name, sub.nameEn)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p
                    className={`${inter.className} mt-3 text-sm text-muted-foreground`}
                  >
                    <LocalizedText
                      es="Sin subcategorías."
                      en="No subcategories."
                    />
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

/* ------------------------------ Servicios ------------------------------- */

export function pubServicesMetadata(locale: Locale): Metadata {
  const en = locale === "en";
  return {
    title: en
      ? "Security installation services in Florida"
      : "Servicios de instalación de seguridad en Florida",
    description: en
      ? "Professional installation of security cameras, alarm systems, access control and maintenance in Florida. Free evaluation: 786-395-1076."
      : "Instalación profesional de cámaras de seguridad, sistemas de alarma, control de acceso y mantenimiento en Florida. Evaluación gratuita: 786-395-1076.",
    alternates: { canonical: "/services" },
  };
}

export async function ServicesPublic() {
  const supabase = await getCatalogSupabase();
  const contact = await getPublicSiteContact();
  const { data, error } = await supabase
    .from("services")
    .select(
      "id, name, name_en, slug, short_description, short_description_en, service_images(id, url, is_primary, sort_order)",
    )
    .order("name", { ascending: true });
  assertRemoteOk(error);

  const rows = (data ?? []) as ServiceRow[];

  return (
    <main className="min-h-[60vh] bg-gradient-to-b from-muted/25 to-background">
      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 md:pt-6 md:pb-4 lg:px-8">
          <MarketingBreadcrumb
            items={[
              { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
              { label: <LocalizedText es="Servicios" en="Services" /> },
            ]}
            className={inter.className}
          />
          <div className="mt-4">
            <HomeSectionHeading
              headingLevel="h1"
              className="max-w-none"
              align="left"
              title={
                <LocalizedText es="Nuestros servicios" en="Our services" />
              }
              description={
                <LocalizedText
                  es="Elige el servicio que necesitas y solicita una evaluación gratuita."
                  en="Choose the service you need and request a free evaluation."
                />
              }
              titleClassName={`${inter.className} text-[28px] font-bold tracking-[0.006em] text-foreground sm:text-[32px]`}
              descriptionClassName={`${inter.className} mt-1 w-full max-w-none text-[15px] font-normal text-muted-foreground sm:text-base`}
            />
          </div>
        </div>
      </div>
      <div className="mx-auto mt-6 max-w-7xl px-4 pb-8 sm:px-6 sm:pb-10 lg:px-8">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 [&>*]:min-h-0">
          {rows.map((s) => (
            <ServiceCardLink
              key={s.id}
              name={s.name}
              nameEn={s.name_en}
              description={s.short_description}
              descriptionEn={s.short_description_en}
              imageUrl={resolvePrimaryServiceImage(s.service_images)}
              href={`/services/${s.slug ?? s.id}`}
              showAdvisorCta={false}
            />
          ))}
        </div>
      </div>
      <BuildSystemCta />
      <ServicePoliciesBlock />
      <ServicesListingAdvisorCta
        phoneDisplay={contact.phoneDisplay}
        phoneTel={contact.phoneTel}
      />
    </main>
  );
}

/* --------------------------- Detalle de servicio ------------------------ */

export async function pubServiceDetailMetadata(
  locale: Locale,
  serviceSlug: string,
): Promise<Metadata> {
  const resolved = await getServiceBySlugOrId(serviceSlug);
  const service = resolved?.service;
  if (!service) return { title: "Servicio" };
  const displayName = storefrontLocalizedText(
    locale,
    service.name,
    service.name_en,
  );
  const shortDescription = storefrontLocalizedText(
    locale,
    service.short_description ?? "",
    service.short_description_en,
  );
  const longDescription = storefrontLocalizedText(
    locale,
    service.description ?? "",
    service.description_en,
  );
  const short =
    shortDescription.trim() ||
    longDescription
      .replace(/<[^>]+>/g, " ")
      .slice(0, 155)
      .trim();
  const description =
    short ||
    (locale === "en"
      ? `${displayName} · Services by Global Computers USA.`
      : `${displayName} · Servicios de Global Computers USA.`);
  return {
    title: displayName,
    description,
    alternates: { canonical: `/services/${service.slug}` },
    ...socialMetadata({
      title: `${displayName} | Global Computers USA`,
      description,
      path: `/services/${service.slug}`,
      image: resolvePrimaryServiceImage(service.images),
    }),
  };
}

export async function ServiceDetailPublic({
  locale,
  serviceSlug,
}: {
  locale: Locale;
  serviceSlug: string;
}) {
  const resolved = await getServiceBySlugOrId(serviceSlug);
  if (!resolved) return notFound();
  const { service, source } = resolved;
  if (source === "id") {
    redirect(`/services/${service.slug}`);
  }

  const [contact, otherServices] = await Promise.all([
    getPublicSiteContact(),
    listStorefrontServiceCards(service.id),
  ]);
  const displayName = storefrontLocalizedText(
    locale,
    service.name,
    service.name_en,
  );
  const shortDescription = storefrontLocalizedText(
    locale,
    service.short_description ?? "",
    service.short_description_en,
  );
  const longDescription = storefrontLocalizedText(
    locale,
    service.description ?? "",
    service.description_en,
  );
  const schemaDescription = (
    shortDescription.trim() ||
    longDescription.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  ).trim();
  const serviceSchema = serviceJsonLd({
    name: displayName,
    description: schemaDescription,
    path: `/services/${service.slug}`,
    image: resolvePrimaryServiceImage(service.images),
  });

  const breadcrumbSchema = breadcrumbJsonLd([
    { name: locale === "en" ? "Home" : "Inicio", path: "/" },
    { name: locale === "en" ? "Services" : "Servicios", path: "/services" },
    { name: displayName },
  ]);

  // Entradas al asistente desde ESTE servicio: llevan el sistema
  // preseleccionado (agregado de Jose, 2026-12-17).
  const wizardHref = wizardHrefForSlug(service.slug);

  const breadcrumbItems = [
    { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
    {
      label: <LocalizedText es="Servicios" en="Services" />,
      href: "/services",
    },
    { label: <LocalizedText es={service.name} en={service.name_en} /> },
  ];

  return (
    <main className="min-h-[60vh] bg-gradient-to-b from-muted/25 to-background lg:bg-background">
      <JsonLd data={serviceSchema} />
      <JsonLd data={breadcrumbSchema} />
      <ServiceHeroBanner
        serviceName={service.name}
        serviceNameEn={service.name_en}
        shortDescription={service.short_description}
        shortDescriptionEn={service.short_description_en}
        textAlign={service.text_align}
        bannerMobileUrl={service.banner_mobile_url}
        bannerTabletUrl={service.banner_tablet_url}
        bannerDesktopUrl={service.banner_desktop_url}
        breadcrumbItems={breadcrumbItems}
        breadcrumbClassName={inter.className}
        wizardHref={wizardHref}
        darkPhoto={service.slug === "sistemas-de-audio"}
      />

      <div className="relative z-10 w-full max-lg:-mt-4 max-lg:pb-8 lg:z-20 lg:-mt-12 lg:mx-auto lg:max-w-7xl lg:px-8 lg:pb-12">
        <ServiceDescriptionContent
          description={service.description}
          descriptionEn={service.description_en}
          className="max-lg:rounded-b-2xl max-lg:border-b max-lg:shadow-sm"
        />
        <ServiceMainPhoto
          imageUrl={resolvePrimaryServiceImage(service.images)}
          serviceName={service.name}
          serviceNameEn={service.name_en}
        />
        <ServiceHeroActions wizardHref={wizardHref} />
        <ServiceProcessSection />
        <ServiceEstimateForm
          defaultService={serviceValueForSlug(service.slug)}
          serviceName={service.name}
          serviceNameEn={service.name_en}
        />
        <ServiceAdvisorCta
          className="mt-2 px-4 sm:px-6 lg:mt-6 lg:px-0"
          serviceName={service.name}
          serviceNameEn={service.name_en}
          phoneDisplay={contact.phoneDisplay}
          phoneTel={contact.phoneTel}
        />
      </div>
      <ServicePoliciesBlock />
      <BuildSystemCta wizardHref={wizardHref} />
      <ServiceOtherServicesSection services={otherServices} />
      <ServiceStickyBar wizardHref={wizardHref} />
    </main>
  );
}

/* ------------------------- Arma tu sistema ------------------------------ */

export function pubBuildSystemMetadata(locale: Locale): Metadata {
  const en = locale === "en";
  return {
    title: en ? "Build your system" : "Arma tu sistema",
    description: en
      ? "Answer a few quick questions and get a free on-site estimate for your alarm, camera or access control system in Florida."
      : "Responde unas preguntas rápidas y recibe un estimado en sitio gratis para tu sistema de alarmas, cámaras o control de acceso en Florida.",
    alternates: { canonical: "/services/arma-tu-sistema" },
  };
}

export async function BuildSystemPublic() {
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

/* --------------------- Ya sé lo que necesito ---------------------- */

export function pubSelfBuildMetadata(locale: Locale): Metadata {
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

export async function SelfBuildPublic() {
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

/* ------------------------------- Contacto ------------------------------- */

export function pubContactMetadata(locale: Locale): Metadata {
  const en = locale === "en";
  return {
    title: en ? "Contact" : "Contacto",
    description: en
      ? "Contact Global Computers USA: 11629 SW 216th St, Miami, FL 33170. Phone 786-395-1076, Monday to Friday 8 AM to 5 PM. Cameras, alarms and access control."
      : "Contacta a Global Computers USA: 11629 SW 216th St, Miami, FL 33170. Teléfono 786-395-1076, lunes a viernes de 8 AM a 5 PM. Cámaras, alarmas y control de acceso.",
    alternates: { canonical: "/contact" },
  };
}

export async function ContactPublic() {
  const contact = await getPublicSiteContact();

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
              headingLevel="h1"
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
          initialSubject=""
          initialService={undefined}
        />
      </div>
    </main>
  );
}
