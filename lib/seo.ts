import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site-url";

/**
 * Utilidades SEO compartidas (auditoría 2026-12-09): Open Graph / Twitter
 * Cards consistentes en todo el sitio y constructores de datos
 * estructurados JSON-LD con datos reales del catálogo y del negocio.
 * Nada aquí inventa contenido: todo sale de los datos que la página ya
 * cargó o de las constantes públicas del negocio en lib/site.ts.
 */

/** Sufijo que la plantilla del layout añade a cada <title> de página. */
export const TITLE_BRAND_SUFFIX = " | Global Computers USA";

/**
 * <title> servido de una ficha de producto (aprobado por Jose, 2026-12-12):
 * casi la mitad de los nombres superan los 70 caracteres y Google los corta
 * con «…» perdiendo el final. El título completo (nombre + sufijo de marca)
 * se capa a 70 caracteres cortando el NOMBRE en frontera de palabra, así se
 * conservan marca, modelo y las primeras palabras clave. Solo cambia el
 * <title>/og:title servido: el nombre del producto en la página (H1,
 * tarjetas, Shopify) queda intacto.
 */
export function productPageTitle(displayName: string): string {
  const full = `${displayName}${TITLE_BRAND_SUFFIX}`;
  if (full.length <= 70) return full;
  const maxNameLength = 70 - TITLE_BRAND_SUFFIX.length;
  let cut = displayName.slice(0, maxNameLength);
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace > 0) cut = cut.slice(0, lastSpace);
  // El corte en frontera de palabra puede dejar un separador colgando
  // («… Mechanical Endstop Unit - | Global Computers USA», auditoría
  // ronda 2): se retiran los separadores finales antes del sufijo.
  cut = cut.replace(/[\s\-—–|·:;,]+$/u, "");
  return `${cut}${TITLE_BRAND_SUFFIX}`;
}

/** Imagen social por defecto (foto real de la tienda, 1536×1024). */
export const DEFAULT_OG_IMAGE = "/images/camaras_de_seguridad.webp";

export const SITE_NAME = "Global Computers USA";

type OpenGraphInput = {
  title: string;
  description: string;
  /** Ruta canónica del sitio, p. ej. "/products/<slug>". */
  path: string;
  /** URL absoluta o ruta de la imagen principal; por defecto la de marca. */
  image?: string | null;
  type?: "website" | "article";
};

/** Bloque openGraph + twitter listo para fusionar en un Metadata. */
export function socialMetadata({
  title,
  description,
  path,
  image,
  type = "website",
}: OpenGraphInput): Pick<Metadata, "openGraph" | "twitter"> {
  const imageUrl = image
    ? image.startsWith("http")
      ? image
      : `${SITE_URL}${image}`
    : `${SITE_URL}${DEFAULT_OG_IMAGE}`;
  return {
    openGraph: {
      title,
      description,
      url: `${SITE_URL}${path}`,
      siteName: SITE_NAME,
      type,
      images: [{ url: imageUrl, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [imageUrl],
    },
  };
}

/**
 * Limpia un texto para meta description: colapsa espacios, quita viñetas
 * y asteriscos de ficha técnica al inicio y corta a ~160 caracteres sin
 * partir palabras.
 */
export function cleanMetaDescription(
  text: string | null | undefined,
  max = 160,
): string {
  if (!text) return "";
  let cleaned = text
    .replace(/\s+/g, " ")
    .replace(/^[\s•*\-–—·]+/, "")
    .trim();
  if (cleaned.length <= max) return cleaned;
  const cut = cleaned.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

/** JSON-LD LocalBusiness/Store del negocio (datos públicos reales). */
export function localBusinessJsonLd(
  contact: {
    address: string;
    email: string;
    phoneDisplay: string;
    phoneTel: string;
  },
  locale: string = "es",
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Store",
    "@id": `${SITE_URL}/#store`,
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    image: `${SITE_URL}${DEFAULT_OG_IMAGE}`,
    logo: `${SITE_URL}/logos/logo.png`,
    description:
      locale === "en"
        ? "Security camera, alarm and access control store in Miami. Equipment sales across the United States and professional installation in Florida."
        : "Tienda de cámaras de seguridad, alarmas y control de acceso en Miami. Venta de equipos a todo Estados Unidos e instalación profesional en Florida.",
    telephone: contact.phoneTel,
    email: contact.email,
    priceRange: "$$",
    address: {
      "@type": "PostalAddress",
      streetAddress: "11629 SW 216th St",
      addressLocality: "Miami",
      addressRegion: "FL",
      postalCode: "33170",
      addressCountry: "US",
    },
    geo: { "@type": "GeoCoordinates", latitude: 25.566953, longitude: -80.379925 },
    openingHoursSpecification: [
      {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
        opens: "08:00",
        closes: "17:00",
      },
    ],
  };
}

/**
 * JSON-LD FAQPage construido SOLO con las preguntas y respuestas reales
 * que la página ya muestra visibles (auditoría SEO ronda 2, 2026-12-10:
 * la home renderiza la sección FAQ desde la tabla `faqs`; el esquema usa
 * exactamente esos mismos textos, en el idioma servido).
 */
export function faqPageJsonLd(
  items: { question: string; answer: string }[],
): Record<string, unknown> | null {
  const valid = items.filter(
    (item) => item.question.trim().length > 0 && item.answer.trim().length > 0,
  );
  if (valid.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: valid.map((item) => ({
      "@type": "Question",
      name: item.question.trim(),
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer.trim(),
      },
    })),
  };
}

/**
 * JSON-LD Service de la ficha de servicio (vuelta SEO 4, 2026-12-12).
 * Todos los campos salen de los datos que la propia página ya carga y
 * muestra: nombre y descripción localizada servida, su URL canónica y su
 * imagen principal real. El proveedor referencia el Store global que el
 * layout ya declara (`#store`), sin duplicar datos del negocio.
 */
export function serviceJsonLd({
  name,
  description,
  path,
  image,
}: {
  name: string;
  description: string;
  path: string;
  image?: string | null;
}): Record<string, unknown> {
  const imageUrl = image
    ? image.startsWith("http")
      ? image
      : `${SITE_URL}${image}`
    : null;
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name,
    ...(description ? { description } : {}),
    url: `${SITE_URL}${path}`,
    ...(imageUrl ? { image: imageUrl } : {}),
    provider: { "@type": "Store", "@id": `${SITE_URL}/#store` },
  };
}

/**
 * JSON-LD ItemList de un listado (vuelta SEO 7, 2026-12-12; extendido en
 * la vuelta SEO 8 a /products, /products/featured, /products/offers y
 * /catalog/<slug>): las páginas de marca y de marca/tipo solo servían
 * BreadcrumbList, sin ningún schema del listado en sí. Los elementos
 * salen EXACTAMENTE de los productos que la página ya cargó y muestra
 * (nombre localizado y URL de ficha de cada uno, en el orden servido y
 * con su posición real dentro del total
 * filtrado); no se inventa ni se omite ningún producto visible. Devuelve
 * null si el listado servido está vacío, para no emitir un ItemList sin
 * elementos.
 *
 * Cada Product lleva `offers` con el precio PÚBLICO (`price_client`),
 * en el mismo formato que la ficha (Search Console marcó error crítico
 * de Fragmentos de productos el 2026-12-13 porque los Product del
 * listado no traían offers, review ni aggregateRating). NUNCA precio
 * de compañía: estos listados se sirven cacheados desde el borde para
 * invitados. Sin precio público válido (> 0) el elemento va sin
 * offers, como antes, antes que emitir un precio equivocado.
 */
export function itemListJsonLd({
  name,
  path,
  totalItems,
  startPosition = 1,
  items,
}: {
  name: string;
  path: string;
  totalItems?: number;
  /** Posición (1-based) del primer elemento dentro del total filtrado. */
  startPosition?: number;
  items: {
    name: string;
    path: string;
    /** Precio público (price_client); nunca el de compañía. */
    priceClient?: number;
    inStock?: boolean;
  }[];
}): Record<string, unknown> | null {
  const valid = items.filter(
    (item) => item.name.trim().length > 0 && item.path.trim().length > 0,
  );
  if (valid.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    url: `${SITE_URL}${path}`,
    numberOfItems: totalItems ?? valid.length,
    itemListElement: valid.map((item, index) => {
      const price = Number(item.priceClient);
      const hasPublicPrice = Number.isFinite(price) && price > 0;
      return {
        "@type": "ListItem",
        position: startPosition + index,
        item: {
          "@type": "Product",
          name: item.name.trim(),
          url: `${SITE_URL}${item.path}`,
          ...(hasPublicPrice
            ? {
                offers: {
                  "@type": "Offer",
                  url: `${SITE_URL}${item.path}`,
                  priceCurrency: "USD",
                  price: price.toFixed(2),
                  availability: item.inStock
                    ? "https://schema.org/InStock"
                    : "https://schema.org/BackOrder",
                  itemCondition: "https://schema.org/NewCondition",
                },
              }
            : {}),
        },
      };
    }),
  };
}

/** JSON-LD BreadcrumbList con rutas reales del sitio. */
export function breadcrumbJsonLd(
  items: { name: string; path?: string }[],
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      ...(item.path ? { item: `${SITE_URL}${item.path}` } : {}),
    })),
  };
}
