import { LocalizedText } from "@/components/i18n/LocalizedText";
import { resolveServiceGalleryImages } from "@/components/marketing/service-card-shared";
import { BuildSystemCta } from "@/components/services/BuildSystemCta";
import { ServiceAdvisorCta } from "@/components/services/ServiceAdvisorCta";
import { ServiceDescriptionContent } from "@/components/services/ServiceDescriptionContent";
import { ServiceEstimateForm } from "@/components/services/ServiceEstimateForm";
import { ServiceGallery } from "@/components/services/ServiceGallery";
import { ServiceHeroActions } from "@/components/services/ServiceHeroActions";
import { ServiceStickyBar } from "@/components/services/ServiceStickyBar";
import { ServiceHeroBanner } from "@/components/services/ServiceHeroBanner";
import { ServiceMainPhoto } from "@/components/services/ServiceMainPhoto";
import { ServiceOtherServicesSection } from "@/components/services/ServiceOtherServicesSection";
import { ServiceProcessSection } from "@/components/services/ServiceProcessSection";
import { serviceValueForSlug } from "@/components/services/service-lead";
import { ServicePoliciesBlock } from "@/components/marketing/ServicePoliciesBlock";
import { getPublicSiteContact } from "@/lib/site-contact.server";
import { inter } from "@/lib/fonts/inter";
import { notFound, redirect } from "next/navigation";
import {
  getServiceBySlugOrId,
  listStorefrontServiceCards,
} from "@/modules/catalog/storefront-services.service";
import { resolvePrimaryServiceImage } from "@/components/marketing/service-card-shared";
import { breadcrumbJsonLd, socialMetadata, serviceJsonLd } from "@/lib/seo";
import { JsonLd } from "@/components/seo/JsonLd";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { storefrontLocalizedText } from "@/modules/catalog/storefront-product.shared";


type Props = {
  params: { serviceSlug: string };
};

export async function generateMetadata({ params }: Props) {
  const { serviceSlug } = await Promise.resolve(params);
  const resolved = await getServiceBySlugOrId(serviceSlug);
  const service = resolved?.service;
  if (!service) return { title: "Servicio" };
  // Localizada según el idioma servido (SEO ronda 2, 2026-12-10): usa los
  // campos *_en reales del servicio cuando la versión servida es inglés.
  const locale = await getServerLocale();
  const displayName = storefrontLocalizedText(locale, service.name, service.name_en);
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
    // OG/Twitter con la imagen real del servicio (SEO 2026-12-09).
    ...socialMetadata({
      title: `${displayName} | Global Computers USA`,
      description,
      path: `/services/${service.slug}`,
      image: resolvePrimaryServiceImage(service.images),
    }),
  };
}

export default async function ServiceSlugPage({ params }: Props) {
  const { serviceSlug } = await Promise.resolve(params);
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
  const galleryImages = resolveServiceGalleryImages(service.images);
  const hasGallery = galleryImages.length > 0;

  // JSON-LD Service (vuelta SEO 4): mismos datos localizados que la
  // metadata de esta página (nombre, descripción corta o larga sin HTML
  // e imagen principal real); sin ningún dato que la página no muestre.
  const locale = await getServerLocale();
  const displayName = storefrontLocalizedText(locale, service.name, service.name_en);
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

  // JSON-LD BreadcrumbList (vuelta SEO 5): la misma jerarquía que el
  // breadcrumb visual de esta página (Inicio → Servicios → servicio),
  // con los nombres localizados servidos y las rutas reales.
  const breadcrumbSchema = breadcrumbJsonLd([
    { name: locale === "en" ? "Home" : "Inicio", path: "/" },
    { name: locale === "en" ? "Services" : "Servicios", path: "/services" },
    { name: displayName },
  ]);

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
        <ServiceHeroActions />
        {hasGallery ? (
          <ServiceGallery
            images={galleryImages}
            serviceName={service.name}
            serviceNameEn={service.name_en}
          />
        ) : null}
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
      <BuildSystemCta />
      <ServiceOtherServicesSection services={otherServices} />
      <ServiceStickyBar />
    </main>
  );
}
