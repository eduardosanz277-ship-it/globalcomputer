/**
 * Ruta del escaparate público cacheable (proyecto de caché de borde,
 * Etapa 3, 2026-12-12): el listado de servicios no pagina (la página
 * dinámica ignora `?page=`), pero el clasificador admite el parámetro
 * y la reescritura lo trae como segmento; esta ruta sirve el mismo
 * listado, igual que hace hoy el árbol dinámico con esa URL.
 */
export const revalidate = 300;

/**
 * Opt-in a generación ISR bajo demanda (ver la nota completa en
 * `[locale]/products/page.tsx`).
 */
export function generateStaticParams() {
  return [];
}

import { ServicesPublic } from "@/components/storefront-public/ContentPublic";

export default async function Page() {
  return <ServicesPublic />;
}
