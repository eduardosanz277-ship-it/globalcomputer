import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "./supabase/middleware";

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
