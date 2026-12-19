import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "./supabase/middleware";
import {
  GC_LOCALE_COOKIE_NAME,
  classifyPublicCacheRequest,
  matchPublicStorefrontPath,
  type PublicStorefrontRoute,
} from "./lib/public-cache-routing";
import {
  SHOPIFY_HANDLE_REDIRECTS,
  SHOPIFY_HANDLE_REDIRECT_ALIASES,
} from "./lib/shopify-handle-redirects";

/** Tabla completa handle → slug: la generada del cruce verificado más
 * los alias manuales documentados al final de ese archivo. */
const HANDLE_REDIRECTS: Readonly<Record<string, string>> = {
  ...SHOPIFY_HANDLE_REDIRECTS,
  ...SHOPIFY_HANDLE_REDIRECT_ALIASES,
};

/**
 * Etapas del proyecto de caché de borde (2026-12-12) con rutas ya
 * construidas en el árbol `(pub)`. Etapa 2: home y listados. Las fichas
 * y las páginas de contenido (Etapa 3) se suman a este conjunto cuando
 * sus rutas existan; mientras tanto esas peticiones siguen el flujo
 * dinámico de siempre. VÁLVULA DE ESCAPE: vaciar este conjunto (o
 * quitar la clasificación) devuelve todo el escaparate al estado
 * dinámico sin tocar el árbol `(pub)`, que queda inerte.
 */
const PUBLIC_CACHE_ENABLED_KINDS: ReadonlySet<PublicStorefrontRoute["kind"]> =
  new Set([
    "home",
    "products",
    "productsFeatured",
    "productsOffers",
    "brand",
    "brandType",
    "catalog",
    // Etapa 3 (2026-12-12): ficha, categorías, servicios, contacto y
    // legales ya tienen ruta en el árbol `(pub)`.
    "productDetail",
    "categories",
    "services",
    "serviceDetail",
    "contact",
    "legal",
  ]);

/**
 * Segmentos raíz que SÍ son rutas reales del sitio (páginas de un nivel
 * de los árboles `(main)` y `(pub)`, más `/catalog`, que no tiene página
 * a secas pero `next.config` lo redirige 308 a `/products`). Todo GET o
 * HEAD de un solo segmento fuera de esta lista es una URL inexistente.
 */
const VALID_ROOT_SEGMENTS: ReadonlySet<string> = new Set([
  "accessibility",
  "admin",
  "brands",
  "cart",
  "catalog",
  "categories",
  "compare",
  "contact",
  "dashboard",
  "image-search",
  "leave-review",
  "login",
  "order-lookup",
  "privacy",
  "products",
  "profile",
  "register",
  "services",
  "shipping-returns",
  "staff",
  "terms",
  "warranty",
]);

/** Next.js 16+: sustituye la convención `middleware.ts` (renombrada a proxy). */
export async function proxy(request: NextRequest) {
  // SEO4-1 (2026-12-12, aprobado por Jose): las rutas dinámicas servían 200
  // con el segmento en mayúsculas (/Products/<slug>, /PRODUCTS/<slug>,
  // /Catalog/alarmas), duplicando cada URL canónica. Todas las rutas y
  // slugs del sitio son minúsculas por construcción, así que cualquier
  // mayúscula en el path se redirige 308 a su forma canónica en minúsculas,
  // conservando la query. Las rutas ya en minúsculas no se tocan y los
  // estáticos quedan fuera por el matcher.
  const { pathname } = request.nextUrl;

  // Handles de Shopify → slug web (2026-12-19): el feed de Google
  // Merchant Center enlaza cada producto con su handle de Shopify
  // (/products/<handle>), pero 1,466 productos viven en la web con un
  // slug distinto, así que ese enlace devolvía 404 y alimentaba la
  // suspensión por «información engañosa». Aquí cada handle conocido
  // redirige 308 a la ficha real del mismo producto ANTES de cualquier
  // otra regla (incluida la de minúsculas, para resolver en un solo
  // salto también los 4 handles con caracteres no-ASCII, cuyo path
  // llega percent-codificado y se decodifica para la búsqueda).
  // La tabla se genera desde el cruce verificado Shopify x Supabase
  // (lib/shopify-handle-redirects.ts); un handle que no está en la
  // tabla sigue el flujo normal sin tocar.
  const productSegment = /^\/products\/([^/]+)$/.exec(pathname);
  if (productSegment) {
    const rawSegment = productSegment[1];
    let decodedSegment = rawSegment;
    try {
      decodedSegment = decodeURIComponent(rawSegment);
    } catch {
      // Segmento con codificación inválida: se busca tal cual llegó.
    }
    const targetSlug =
      HANDLE_REDIRECTS[decodedSegment] ?? HANDLE_REDIRECTS[rawSegment];
    if (targetSlug) {
      const url = request.nextUrl.clone();
      url.pathname = `/products/${targetSlug}`;
      return NextResponse.redirect(url, 308);
    }
  }

  const lowerPathname = pathname.toLowerCase();
  if (lowerPathname !== pathname) {
    const url = request.nextUrl.clone();
    url.pathname = lowerPathname;
    return NextResponse.redirect(url, 308);
  }

  // Guardia SEO del árbol público: una visita directa a `/en/…` o `/es/…`
  // de escaparate redirige 308 a la URL canónica sin prefijo (las rutas
  // con prefijo solo existen como destino interno de la reescritura; sin
  // esta guardia serían duplicados indexables).
  const localePrefix = /^\/(en|es)(\/.*)?$/.exec(pathname);
  if (localePrefix) {
    const rest = localePrefix[2] ?? "/";
    if (matchPublicStorefrontPath(rest)) {
      const url = request.nextUrl.clone();
      url.pathname = rest;
      return NextResponse.redirect(url, 308);
    }
  }

  // 404 duro de raíz (Ronda UI 2, 2026-12-14): un GET/HEAD de UN solo
  // segmento que no es ruta real caía en `(pub)/[locale]` como si el
  // segmento fuera un idioma inválido, y el layout respondía 200 (soft
  // 404) con la vista de marca dentro de la carcasa. Aquí se reescribe
  // a una ruta interna inexistente de dos segmentos para que Next
  // resuelva el 404 global con marca con estado 404 real, sin cambiar
  // la URL del visitante. Los segmentos con punto quedan fuera
  // (archivos servidos tipo `manifest.json`, que no son páginas), y
  // `/en` y `/es` ya salieron arriba por la guardia de prefijo.
  if (request.method === "GET" || request.method === "HEAD") {
    const segments = pathname.split("/").filter(Boolean);
    if (
      segments.length === 1 &&
      !segments[0].includes(".") &&
      !VALID_ROOT_SEGMENTS.has(segments[0])
    ) {
      const url = request.nextUrl.clone();
      url.pathname = `/__not-found__/${segments[0]}`;
      url.search = "";
      return NextResponse.rewrite(url);
    }
  }

  // Clasificación de caché de borde: GET anónimo (sin cookie de sesión
  // Supabase), ruta de escaparate habilitada y query vacía o solo
  // `?page=N` → reescritura interna al árbol ISR `(pub)/[locale]`. La
  // respuesta de una petición reescrita no pasa por `updateSession` y no
  // lleva Set-Cookie: es la condición para que el borde la comparta.
  // Todo lo demás sigue el flujo dinámico actual, sin tocar.
  if (request.method === "GET") {
    const route = matchPublicStorefrontPath(pathname);
    if (route && PUBLIC_CACHE_ENABLED_KINDS.has(route.kind)) {
      const rawParams = request.nextUrl.searchParams;
      const keys = [...new Set(rawParams.keys())];
      // `_rsc` es el parámetro interno del router de Next (payload RSC y
      // prefetch): no es un filtro del visitante, se tolera y se descarta
      // en la reescritura (la página viaja como segmento). Cualquier otra
      // clave (filtros, orden, búsqueda) deja la petición en el dinámico.
      const onlyPageAndRsc = keys.every(
        (key) => key === "page" || key === "_rsc",
      );
      if (onlyPageAndRsc) {
        const effectiveParams = new URLSearchParams();
        const page = rawParams.get("page");
        if (page !== null) effectiveParams.set("page", page);
        const decision = classifyPublicCacheRequest({
          method: request.method,
          pathname,
          searchParams: effectiveParams,
          cookieNames: request.cookies.getAll().map((cookie) => cookie.name),
          localeCookieValue: request.cookies.get(GC_LOCALE_COOKIE_NAME)
            ?.value,
          acceptLanguage: request.headers.get("accept-language"),
        });
        if (decision) {
          const url = request.nextUrl.clone();
          url.pathname = decision.rewriteTo;
          url.search = "";
          return NextResponse.rewrite(url);
        }
      }
    }
  }

  return updateSession(request);
}

/**
 * Excluye estáticos, imágenes y los endpoints internos de Next (`/_next`, HMR).
 * Esas rutas no llevan sesión. Las páginas de la app siguen pasando por el proxy
 * en producción igual que antes.
 */
export const config = {
  matcher: [
    "/((?!_next/|__nextjs|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|map|woff2?|ttf|txt|xml)$).*)",
  ],
};
