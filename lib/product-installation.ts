import type { ContactServiceValue } from "@/modules/site/contact-requests.schema";

/**
 * CRITERIO DE PRODUCTO INSTALABLE (bloque «¿Lo quieres instalado?» de la
 * ficha; revisión UX aprobada por Jose el 2026-12-06).
 *
 * Global vende productos a todo EE. UU., pero el servicio de instalación
 * es solo Florida. El bloque solo debe aparecer en productos que un
 * técnico instala en sitio, y el criterio se apoya en la taxonomía real
 * de la tienda (verificado contra el catálogo activo el 2026-12-06,
 * 3,306 productos):
 *
 * - La categoría (familia) del producto manda. Son instalables las
 *   familias `camaras-de-seguridad`, `kits-de-seguridad`, `grabadores`,
 *   `alarmas` y `control-de-acceso` (2,501 productos). En la taxonomía
 *   vigente, la automatización (operadores de portón, barreras,
 *   torniquetes y bolardos de CAME y DoorKing) y los intercomunicadores
 *   viven dentro de `control-de-acceso`, así que quedan cubiertos sin
 *   regla aparte.
 * - NO son instalables `accesorios` (incluye repuestos y componentes),
 *   `redes` (switches, cables, fibra) ni `almacenamiento` (discos, NAS):
 *   son productos de envío, no de instalación.
 * - El cruce categoría × tipo de marca está limpio en el catálogo: ningún
 *   producto de una familia instalable lleva tipo de accesorio, así que
 *   no hace falta veto por tipo.
 *
 * El servicio devuelto es el valor del selector del formulario de
 * contacto (`CONTACT_SERVICE_OPTIONS`), para precargarlo en el flujo:
 * alarmas → «alarmas»; control de acceso e intercomunicadores →
 * «control-acceso»; automatización (tipos de portón, barrera,
 * torniquete, bolardo, puertas automáticas, estacionamiento y
 * persianas) → «otro», porque el formulario no tiene opción de
 * automatización; cámaras, kits y grabadores → «camaras».
 */
export const INSTALLABLE_CATEGORY_SLUGS: ReadonlySet<string> = new Set([
  "camaras-de-seguridad",
  "kits-de-seguridad",
  "grabadores",
  "alarmas",
  "control-de-acceso",
]);

export const AUTOMATION_BRAND_TYPE_SLUGS: ReadonlySet<string> = new Set([
  "operadores-de-porton",
  "barreras",
  "barreras-vehiculares",
  "torniquetes",
  "bolardos",
  "puertas-automaticas",
  "portones",
  "estacionamiento",
  "persianas",
  "automatizacion",
]);

export type ProductInstallationInfo = {
  /** Servicio del formulario de contacto que corresponde al producto. */
  service: ContactServiceValue;
};

export function resolveProductInstallation(input: {
  categorySlug: string | null;
  brandTypeSlug: string | null;
}): ProductInstallationInfo | null {
  const { categorySlug, brandTypeSlug } = input;
  if (!categorySlug || !INSTALLABLE_CATEGORY_SLUGS.has(categorySlug)) {
    return null;
  }
  if (categorySlug === "alarmas") {
    return { service: "alarmas" };
  }
  if (categorySlug === "control-de-acceso") {
    if (brandTypeSlug && AUTOMATION_BRAND_TYPE_SLUGS.has(brandTypeSlug)) {
      return { service: "otro" };
    }
    return { service: "control-acceso" };
  }
  return { service: "camaras" };
}
