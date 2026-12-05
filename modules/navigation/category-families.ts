import {
  NavigationBrand,
  NavigationBrandType,
  NavigationCategoryFamily,
  NavigationCategoryLeaf,
} from "./navigation.types";

/**
 * Menú «Categorías» por familia → hojas Marca + Tipo (orden de Jose, 2026-11-28).
 *
 * Cada hoja es exactamente un `brand_types` de una sola marca y enlaza a su
 * página existente `/brands/<marca>/<tipo>`; ninguna hoja mezcla marcas.
 * Solo entran tipos activos con al menos un producto activo.
 */

type FamilyDef = {
  id: string;
  name: string;
  nameEn: string;
  order: number;
};

const FAMILIES: FamilyDef[] = [
  { id: "alarmas", name: "Alarmas", nameEn: "Alarms", order: 1 },
  {
    id: "camaras",
    name: "Cámaras de Seguridad",
    nameEn: "Security Cameras",
    order: 2,
  },
  { id: "grabadores", name: "Grabadores", nameEn: "Recorders", order: 3 },
  { id: "kits", name: "Kits de Seguridad", nameEn: "Security Kits", order: 4 },
  {
    id: "control-acceso",
    name: "Control de Acceso",
    nameEn: "Access Control",
    order: 5,
  },
  { id: "redes", name: "Redes", nameEn: "Networking", order: 6 },
  { id: "accesorios", name: "Accesorios", nameEn: "Accessories", order: 7 },
  // Automatización (líneas CAME, orden de Jose, 2026-12-05): el menú no
  // tenía familia para estas líneas y sus productos solo se alcanzaban
  // desde la página de la marca. Van tras las familias existentes, en el
  // orden propio de las líneas; cada una solo aparece si su tipo tiene al
  // menos un producto activo (misma regla de siempre).
  { id: "portones", name: "Portones", nameEn: "Gates", order: 8 },
  { id: "barreras", name: "Barreras", nameEn: "Barriers", order: 9 },
  { id: "torniquetes", name: "Torniquetes", nameEn: "Turnstiles", order: 10 },
  {
    id: "puertas-automaticas",
    name: "Puertas Automáticas",
    nameEn: "Automatic Doors",
    order: 11,
  },
  {
    id: "estacionamiento",
    name: "Estacionamiento",
    nameEn: "Parking",
    order: 12,
  },
  { id: "bolardos", name: "Bolardos", nameEn: "Bollards", order: 13 },
  {
    id: "persianas",
    name: "Persianas",
    nameEn: "Shutters and Blinds",
    order: 14,
  },
  {
    id: "dispositivos-electronicos",
    name: "Dispositivos Electrónicos",
    nameEn: "Electronic Devices",
    order: 15,
  },
  { id: "repuestos", name: "Repuestos", nameEn: "Spare Parts", order: 16 },
];

/** Orden de marcas dentro de cada familia (la secuencia de Jose). */
const BRAND_ORDER: Record<string, number> = {
  hikvision: 0,
  uniview: 1,
  "ajax-sys": 2,
};

const brandRank = (brandSlug: string) => BRAND_ORDER[brandSlug] ?? 50;

/** Nombre corto de marca para las etiquetas (Jose dice «Alarma Ajax»). */
const brandShortName = (brand: NavigationBrand) =>
  brand.slug === "ajax-sys" ? "Ajax" : brand.name;

const brandShortNameEn = (brand: NavigationBrand) =>
  brand.slug === "ajax-sys" ? "Ajax" : (brand.nameEn ?? brand.name);

type LeafPlacement = {
  familyId: string;
  /** Clave de ordenación dentro de la familia (menor primero). */
  sort: [number, number, number];
  name: string;
  nameEn: string;
};

const CAMERA_FORMATS: Record<
  string,
  { es: string; en: string; formatOrder: number }
> = {
  "camaras-domo": { es: "Domo", en: "Dome", formatOrder: 1 },
  "camaras-bullet": { es: "Bullet", en: "Bullet", formatOrder: 2 },
  "camaras-turret": { es: "Turret", en: "Turret", formatOrder: 3 },
  "camaras-ptz": { es: "PTZ", en: "PTZ", formatOrder: 4 },
  "fisheye-y-panoramicas": {
    es: "Fisheye y Panorámicas",
    en: "Fisheye & Panoramic",
    formatOrder: 5,
  },
  "camaras-interiores": { es: "Interiores", en: "Indoor", formatOrder: 6 },
};

/**
 * Tipos residuales sin formato documentado (regla de Jose, 2026-11-28):
 * NO llevan hoja en el menú «Categorías» ni saco genérico nuevo; sus
 * productos quedan solo en la vista general de su marca.
 */
const CAMERA_RESIDUAL_SLUGS = new Set([
  "hikvision-ip-camara",
  "uniview-ip-camara",
]);

/** Componentes del sistema de alarma Ajax, en orden lógico del sistema. */
const AJAX_ALARM_COMPONENTS: Record<string, number> = {
  hubs: 1,
  "sensores-de-movimiento": 2,
  "sensores-de-apertura-y-cristal": 3,
  "detectores-de-incendio": 4,
  "sensores-ambientales": 5,
  "teclados-y-controles": 6,
  sirenas: 7,
  "botones-de-emergencia": 8,
  repetidores: 9,
  automatizacion: 10,
  "modulos-e-integracion": 11,
};

const ACCESS_TYPE_ORDER: Record<string, number> = {
  "control-de-acceso": 0,
  videoporteros: 1,
  intercomunicadores: 2,
};

/**
 * Líneas de automatización (hoy solo CAME las tiene como `brand_types`):
 * cada tipo es su propia familia en el menú, con la hoja «<Tipo> <Marca>».
 * El id de familia coincide con el slug del tipo.
 */
const AUTOMATION_FAMILY_SLUGS = new Set([
  "portones",
  "barreras",
  "torniquetes",
  "puertas-automaticas",
  "estacionamiento",
  "bolardos",
  "persianas",
  "dispositivos-electronicos",
  "repuestos",
]);

function classifyLeaf(
  brand: NavigationBrand,
  type: NavigationBrandType,
): LeafPlacement | null {
  const slug = type.slug;
  const brandEs = brandShortName(brand);
  const brandEn = brandShortNameEn(brand);
  const rank = brandRank(brand.slug);
  const typeEn = type.nameEn ?? type.name;

  // Cámaras por formato: marca primero, formato después («en UNV lo mismo»).
  const format = CAMERA_FORMATS[slug];
  if (format) {
    return {
      familyId: "camaras",
      sort: [rank, format.formatOrder, 0],
      name: `Cámaras ${brandEs} ${format.es}`,
      nameEn: `${brandEn} ${format.en} Cameras`,
    };
  }

  // Grabadores: primero todos los DVR, después todos los NVR (secuencia de Jose).
  if (slug === "dvr" || slug.endsWith("-dvr")) {
    return {
      familyId: "grabadores",
      sort: [0, rank, 0],
      name: `DVR ${brandEs}`,
      nameEn: `DVR ${brandEn}`,
    };
  }
  if (slug === "nvr" || slug.endsWith("-nvr")) {
    return {
      familyId: "grabadores",
      sort: [1, rank, 0],
      name: `NVR ${brandEs}`,
      nameEn: `NVR ${brandEn}`,
    };
  }

  // Alarmas: la categoría completa de la marca («Alarma Hikvision»).
  if (slug === "alarmas") {
    return {
      familyId: "alarmas",
      sort: [0, rank, 0],
      name: `Alarma ${brandEs}`,
      nameEn: `${brandEn} Alarm`,
    };
  }
  // Alarmas: componentes del sistema (Ajax), tras las categorías completas.
  const componentOrder = AJAX_ALARM_COMPONENTS[slug];
  if (componentOrder !== undefined) {
    return {
      familyId: "alarmas",
      sort: [1, componentOrder, rank],
      name: `${type.name} ${brandEs}`,
      nameEn: `${brandEn} ${typeEn}`,
    };
  }

  // Kits de la marca.
  if (slug.includes("kit")) {
    return {
      familyId: "kits",
      sort: [rank, 0, 0],
      name: `${type.name} ${brandEs}`,
      nameEn: `${brandEn} ${typeEn}`,
    };
  }

  // Control de acceso, videoporteros e intercomunicadores.
  const accessOrder = ACCESS_TYPE_ORDER[slug];
  if (accessOrder !== undefined) {
    return {
      familyId: "control-acceso",
      sort: [accessOrder, rank, 0],
      name: `${type.name} ${brandEs}`,
      nameEn: `${brandEn} ${typeEn}`,
    };
  }

  if (slug === "redes") {
    return {
      familyId: "redes",
      sort: [rank, 0, 0],
      name: `${type.name} ${brandEs}`,
      nameEn: `${brandEn} ${typeEn}`,
    };
  }

  if (slug === "accesorios") {
    return {
      familyId: "accesorios",
      sort: [rank, 0, 0],
      name: `${type.name} ${brandEs}`,
      nameEn: `${brandEn} ${typeEn}`,
    };
  }

  // Automatización: cada línea es su propia familia («Portones CAME»).
  if (AUTOMATION_FAMILY_SLUGS.has(slug)) {
    return {
      familyId: slug,
      sort: [rank, 0, 0],
      name: `${type.name} ${brandEs}`,
      nameEn: `${brandEn} ${typeEn}`,
    };
  }

  // TVCC (línea de video de CAME): va en Cámaras de Seguridad, tras los
  // formatos de cámara, porque es la línea de cámaras de la marca aunque
  // no se divida por formato.
  if (slug === "tvcc") {
    return {
      familyId: "camaras",
      sort: [rank, 7, 0],
      name: `${type.name} ${brandEs}`,
      nameEn: `${brandEn} ${typeEn}`,
    };
  }

  return null;
}

const compareSort = (a: [number, number, number], b: [number, number, number]) =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * Construye las familias del menú «Categorías» desde las marcas y sus tipos,
 * usando el conteo de productos activos por `brand_type_id`.
 * Toda categoría mapeada con productos queda ubicada en su familia; los tipos
 * residuales sin formato documentado se omiten a propósito (regla de Jose:
 * viven solo en la vista general de su marca).
 */
export function buildCategoryFamilies(
  brands: NavigationBrand[],
  activeCountByBrandTypeId: Map<string, number>,
): NavigationCategoryFamily[] {
  const leavesByFamily = new Map<
    string,
    { sort: [number, number, number]; leaf: NavigationCategoryLeaf }[]
  >();

  for (const brand of brands) {
    for (const type of brand.brandTypes) {
      const productCount = activeCountByBrandTypeId.get(type.id) ?? 0;
      if (productCount <= 0) continue;

      // Sin formato documentado: sin hoja en «Categorías» (regla de Jose);
      // esos productos viven solo en la vista general de su marca.
      if (CAMERA_RESIDUAL_SLUGS.has(type.slug)) continue;

      let placement = classifyLeaf(brand, type);
      if (!placement) {
        // Tipo sin familia definida: no se fuerza en ninguna familia (la de
        // Accesorios solo agrupa las hojas de accesorios de cada marca).
        console.warn(
          `Navigation: brand type sin familia en el menú Categorías: ${brand.slug}/${type.slug}`,
        );
        continue;
      }

      const leaf: NavigationCategoryLeaf = {
        id: type.id,
        name: placement.name,
        nameEn: placement.nameEn,
        href: `/brands/${brand.slug}/${type.slug}`,
        productCount,
      };
      const bucket = leavesByFamily.get(placement.familyId) ?? [];
      bucket.push({ sort: placement.sort, leaf });
      leavesByFamily.set(placement.familyId, bucket);
    }
  }

  return FAMILIES.slice()
    .sort((a, b) => a.order - b.order)
    .map((family) => {
      const entries = (leavesByFamily.get(family.id) ?? [])
        .slice()
        .sort((a, b) => compareSort(a.sort, b.sort));
      return {
        id: family.id,
        name: family.name,
        nameEn: family.nameEn,
        slug: family.id,
        leaves: entries.map((entry) => entry.leaf),
      };
    })
    .filter((family) => family.leaves.length > 0);
}
