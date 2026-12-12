import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "./supabase/middleware";
import {
  GC_LOCALE_COOKIE_NAME,
  classifyPublicCacheRequest,
  matchPublicStorefrontPath,
  type PublicStorefrontRoute,
} from "./lib/public-cache-routing";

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
