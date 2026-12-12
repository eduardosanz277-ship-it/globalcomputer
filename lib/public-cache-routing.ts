/**
 * Clasificación de peticiones para el escaparate PÚBLICO cacheable
 * (proyecto de caché de borde, 2026-12-12; diseño en
 * HF/proyecto_cache_borde_20261212.md §3.2).
 *
 * Funciones PURAS, sin `next/headers` ni sesión: las consume el proxy
 * (middleware) para decidir si una petición GET anónima se reescribe al
 * árbol ISR `(pub)/[locale]` o sigue el flujo dinámico actual. Todavía
 * sin consumidor en producción: el proxy las conecta en la Etapa 2,
 * junto con la migración del árbol.
 *
 * Reglas que implementa (innegociables del proyecto):
 * - Con cookie de sesión Supabase (presencia, no validez) NUNCA se sirve
 *   el árbol cacheado: las cuentas con login van siempre al dinámico.
 * - Solo se cachea la vista por defecto de cada listado y su paginación
 *   (`?page=N` como única query admitida). Filtros, orden o búsqueda van
 *   al dinámico.
 * - El idioma de la variante sale de la cookie `gc_locale` si es válida;
 *   si no, de `Accept-Language`; si nada aplica, inglés — exactamente el
 *   mismo orden que `getServerLocale()` aplica hoy en el árbol dinámico.
 */
import type { Locale } from "@/components/i18n/translations";
import { SUPPORTED_LOCALES } from "@/components/i18n/translations";
import {
  GC_LOCALE_COOKIE_NAME,
  parseLocaleCookieValue,
} from "@/lib/i18n/locale-cookie";
import { recognizedAppLocale } from "@/lib/i18n/parse-locale";

export { GC_LOCALE_COOKIE_NAME };

/**
 * Nombre de cookie de sesión de Supabase Auth: `sb-<ref>-auth-token` y sus
 * fragmentos `.0`, `.1`, … cuando el valor se parte por tamaño.
 */
const SUPABASE_AUTH_COOKIE_RE = /^sb-.+-auth-token(?:\.\d+)?$/;

export function hasSupabaseAuthCookie(cookieNames: string[]): boolean {
  return cookieNames.some((name) => SUPABASE_AUTH_COOKIE_RE.test(name));
}

/**
 * Espejo puro de `localeFromAcceptLanguage` (lib/i18n/server-locale.ts):
 * vive aquí para no arrastrar `next/headers` al paquete del middleware.
 * Si cambia la regla de detección, hay que cambiarla en los dos sitios.
 */
export function publicLocaleFromAcceptLanguage(
  acceptLanguage: string | null | undefined,
): Locale {
  if (!acceptLanguage) return "en";

  const entries = acceptLanguage
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.split(";").map((s) => s.trim());
      let q = 1;
      for (const param of params) {
        if (param.startsWith("q=")) {
          const parsed = Number.parseFloat(param.slice(2));
          if (!Number.isNaN(parsed)) q = parsed;
        }
      }
      return { tag: tag?.toLowerCase() ?? "", q, index };
    })
    .filter((entry) => entry.tag && entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);

  for (const entry of entries) {
    const locale = recognizedAppLocale(entry.tag);
    if (locale && SUPPORTED_LOCALES.includes(locale)) {
      return locale;
    }
  }

  return "en";
}

/** Locale de la variante pública: cookie válida → Accept-Language → en. */
export function resolvePublicLocale(input: {
  localeCookieValue: string | null | undefined;
  acceptLanguage: string | null | undefined;
}): Locale {
  const fromCookie = parseLocaleCookieValue(input.localeCookieValue);
  if (fromCookie && SUPPORTED_LOCALES.includes(fromCookie)) {
    return fromCookie;
  }
  return publicLocaleFromAcceptLanguage(input.acceptLanguage);
}

/** Rutas de escaparate que el árbol `(pub)` sabe servir (por etapas). */
export type PublicStorefrontRoute =
  | { kind: "home" }
  | { kind: "products" }
  | { kind: "productsFeatured" }
  | { kind: "productsOffers" }
  | { kind: "productDetail"; slug: string }
  | { kind: "brand"; brandSlug: string }
  | { kind: "brandType"; brandSlug: string; brandTypeSlug: string }
  | { kind: "catalog"; slugPath: string[] }
  | { kind: "categories" }
  | { kind: "services" }
  | { kind: "serviceDetail"; serviceSlug: string }
  | { kind: "contact" }
  | { kind: "legal"; page: string };

const LEGAL_PAGES = new Set([
  "privacy",
  "terms",
  "warranty",
  "shipping-returns",
  "accessibility",
]);

function isSlugSegment(value: string): boolean {
  return value.length > 0 && !value.includes(".");
}

/**
 * Reconoce la ruta pública de escaparate de un pathname ya normalizado
 * (minúsculas, sin barra final salvo la raíz). Devuelve `null` para todo
 * lo demás (admin, auth, cuenta, carrito, API, búsqueda por foto, etc.).
 */
export function matchPublicStorefrontPath(
  pathname: string,
): PublicStorefrontRoute | null {
  if (pathname === "/") return { kind: "home" };

  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  const [first, second, third] = segments;

  if (segments.length === 1) {
    if (first === "products") return { kind: "products" };
    if (first === "categories") return { kind: "categories" };
    if (first === "services") return { kind: "services" };
    if (first === "contact") return { kind: "contact" };
    if (LEGAL_PAGES.has(first)) return { kind: "legal", page: first };
    return null;
  }

  if (first === "products" && segments.length === 2) {
    if (second === "featured") return { kind: "productsFeatured" };
    if (second === "offers") return { kind: "productsOffers" };
    if (isSlugSegment(second)) return { kind: "productDetail", slug: second };
    return null;
  }

  if (first === "brands") {
    if (segments.length === 2 && isSlugSegment(second)) {
      return { kind: "brand", brandSlug: second };
    }
    if (segments.length === 3 && isSlugSegment(second) && isSlugSegment(third)) {
      return { kind: "brandType", brandSlug: second, brandTypeSlug: third };
    }
    return null;
  }

  if (first === "catalog" && segments.length >= 2) {
    if (segments.every(isSlugSegment)) {
      return { kind: "catalog", slugPath: segments.slice(1) };
    }
    return null;
  }

  if (first === "services" && segments.length === 2 && isSlugSegment(second)) {
    return { kind: "serviceDetail", serviceSlug: second };
  }

  return null;
}

/**
 * La vista cacheable admite como mucho el parámetro `page` (entero ≥ 1) y
 * ningún otro. Devuelve el número de página (1 si no hay query) o `null`
 * si la query trae cualquier otra cosa (filtros, orden, búsqueda…), en
 * cuyo caso la petición va al árbol dinámico.
 */
export function extractCacheablePageParam(
  searchParams: URLSearchParams,
): number | null {
  let page = 1;
  for (const key of searchParams.keys()) {
    if (key !== "page") return null;
  }
  const raw = searchParams.get("page");
  if (raw === null) return page;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return null;
  return parsed;
}

/**
 * Ruta interna del árbol `(pub)` para una ruta pública y una página: el
 * idioma va como primer segmento y la paginación como segmento
 * `page/<N>` (solo si N > 1), para que las páginas públicas no lean
 * `searchParams` (que forzaría render dinámico). La URL pública no
 * cambia: esto solo existe tras la reescritura del middleware.
 */
export function buildPublicRewritePath(
  locale: Locale,
  route: PublicStorefrontRoute,
  page: number,
): string {
  const pageSuffix = page > 1 ? `/page/${page}` : "";
  switch (route.kind) {
    case "home":
      return `/${locale}`;
    case "products":
      return `/${locale}/products${pageSuffix}`;
    case "productsFeatured":
      return `/${locale}/products/featured${pageSuffix}`;
    case "productsOffers":
      return `/${locale}/products/offers${pageSuffix}`;
    case "productDetail":
      return `/${locale}/products/${route.slug}`;
    case "brand":
      return `/${locale}/brands/${route.brandSlug}${pageSuffix}`;
    case "brandType":
      return `/${locale}/brands/${route.brandSlug}/${route.brandTypeSlug}${pageSuffix}`;
    case "catalog":
      return `/${locale}/catalog/${route.slugPath.join("/")}${pageSuffix}`;
    case "categories":
      return `/${locale}/categories`;
    case "services":
      return `/${locale}/services${pageSuffix}`;
    case "serviceDetail":
      return `/${locale}/services/${route.serviceSlug}`;
    case "contact":
      return `/${locale}/contact`;
    case "legal":
      return `/${locale}/${route.page}`;
  }
}

/**
 * Decisión completa del middleware para una petición: reescribir al
 * árbol público (con la ruta interna) o dejarla en el flujo dinámico.
 * Solo GET y solo sin cookie de sesión.
 */
export function classifyPublicCacheRequest(input: {
  method: string;
  pathname: string;
  searchParams: URLSearchParams;
  cookieNames: string[];
  localeCookieValue: string | null | undefined;
  acceptLanguage: string | null | undefined;
}): { rewriteTo: string } | null {
  if (input.method !== "GET") return null;
  if (hasSupabaseAuthCookie(input.cookieNames)) return null;

  const route = matchPublicStorefrontPath(input.pathname);
  if (!route) return null;

  const page = extractCacheablePageParam(input.searchParams);
  if (page === null) return null;

  const locale = resolvePublicLocale({
    localeCookieValue: input.localeCookieValue,
    acceptLanguage: input.acceptLanguage,
  });
  return { rewriteTo: buildPublicRewritePath(locale, route, page) };
}
