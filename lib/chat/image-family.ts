import "server-only";

import type { PhotoFamily } from "@/lib/chat/image-vision";

/**
 * Taxonomía de familias para la búsqueda por foto (2026-12-06,
 * incidente n.º 3). Dos lados que deben hablar el mismo idioma:
 *
 * - La familia FOTOGRAFIADA, que sale de la lectura por visión
 *   (lib/chat/image-vision.ts, vocabulario PhotoFamily).
 * - La familia de cada producto del CATÁLOGO, derivada de su tipo
 *   (brand_types.slug) y, cuando el tipo es genérico (la «alarmas»
 *   única de Ajax por regla de Jose, las cámaras IP sin formato en el
 *   tipo, los accesorios), de palabras del NOMBRE oficial del
 *   producto. Nunca de las letras del SKU: la identidad sale de la
 *   designación documentada, igual que en la clasificación del
 *   catálogo.
 *
 * FAMILY_COMPAT dice qué familias de catálogo pueden mostrarse para
 * cada familia fotografiada. Lo que no comparte familia no se muestra
 * (el pecado original de esta función: una PTZ devolviendo una
 * estación de puerta al 0.6663).
 */

export type CatalogFamily =
  | "turret"
  | "bullet"
  | "dome"
  | "ptz"
  | "fisheye"
  | "box"
  | "camera_generic"
  | "kit"
  | "door_station"
  | "indoor_monitor"
  | "motion"
  | "opening"
  | "glassbreak"
  | "smoke"
  | "flood"
  | "environmental"
  | "keypad"
  | "remote"
  | "panic"
  | "hub"
  | "siren"
  | "alarm_module"
  | "alarm_other"
  | "recorder"
  | "gate_operator"
  | "barrier"
  | "turnstile"
  | "mount"
  | "accessory"
  | "network"
  | "power"
  | "storage"
  | "access_control"
  | "automation"
  | "service"
  | "other";

function nameHas(name: string, ...needles: string[]): boolean {
  return needles.some((needle) => name.includes(needle));
}

/** Familia de cámara según el nombre, para tipos genéricos de cámara. */
function cameraFamilyFromName(name: string): CatalogFamily {
  if (nameHas(name, "turret", "torreta")) return "turret";
  if (nameHas(name, "bullet", "bala")) return "bullet";
  if (nameHas(name, "ptz", "speed dome", "dome ptz")) return "ptz";
  if (nameHas(name, "fisheye", "panorám", "panoram")) return "fisheye";
  if (nameHas(name, "domo", "dome", "minidome", "mini dome")) return "dome";
  if (nameHas(name, "box camera", "tipo box", "cámara box")) return "box";
  return "camera_generic";
}

/**
 * Familia de un dispositivo de alarma según su nombre. Cubre Ajax
 * (tipo único «alarmas» por regla de Jose) y las alarmas de otras
 * marcas (Hikvision AX PRO y similares) con el mismo criterio: la
 * designación del producto manda.
 */
function alarmFamilyFromName(name: string): CatalogFamily {
  if (
    nameHas(
      name,
      "motionprotect",
      "motioncam",
      "curtain",
      "cortina",
      "pir",
      "movimiento",
      "motion",
      "dualcurtain",
    )
  ) {
    return "motion";
  }
  if (nameHas(name, "glassprotect", "cristal", "glass")) return "glassbreak";
  if (
    nameHas(
      name,
      "doorprotect",
      "magnético",
      "magnetico",
      "contacto",
      "apertura",
      "opening",
    )
  ) {
    return "opening";
  }
  if (
    nameHas(name, "fireprotect", "humo", "smoke", "incendio", "heat", "calor")
  ) {
    return "smoke";
  }
  if (nameHas(name, "leaksprotect", "inundación", "inundacion", "fuga", "leak", "flood", "agua")) {
    return "flood";
  }
  if (nameHas(name, "keypad", "teclado")) return "keypad";
  if (nameHas(name, "spacecontrol")) return "remote";
  if (
    nameHas(name, "control remoto", "mando", "llavero", "transmisor", "remote control")
  ) {
    return "remote";
  }
  if (nameHas(name, "siren", "sirena")) return "siren";
  if (nameHas(name, "button", "botón", "boton", "pánico", "panico", "panic")) {
    return "panic";
  }
  if (nameHas(name, "hub", "panel de control", "central de alarma")) {
    return "hub";
  }
  if (
    nameHas(
      name,
      "relay",
      "wallswitch",
      "socket",
      "multitransmitter",
      "fibra",
      "bridge",
      "lightswitch",
      "dimmer",
      "módulo",
      "modulo",
    )
  ) {
    return "alarm_module";
  }
  // Un «Detector» de alarma que no es de humo, inundación, cristal ni
  // apertura es un detector de movimiento (p. ej. los «Detector de
  // Doble Tecnología» Hikvision AX PRO: PIR + microondas).
  if (nameHas(name, "detector")) return "motion";
  return "alarm_other";
}

/**
 * Designaciones de PIEZA dentro de los tipos de automatización de
 * portones (CAME): frases fuertes que nombran el componente como
 * cabeza del producto (una caja de cimentación «for gearmotors»
 * sigue siendo la caja, no el motor). Si ninguna frase fuerte
 * aparece, mandan las palabras de operador; las palabras débiles de
 * pieza (cadena, cremallera) solo cuentan sin designación de
 * operador («Chain drive device» es pieza; «gearmotor with chain
 * drive» es operador).
 */
const GATE_PART_STRONG_RE =
  /foundation[-\s]box|foundation[-\s]casing|caja de cimentaci|rack module|chain drive|transmission tube|transmission lever|drive[-\s]arm|lock cylinder|electric lock|cerradura|release device|release handle|pull[-\s]cord|limit[-\s]switch system|heating system|control panel|control card|cuadro de control|spring shaft|floor pad|joint for|dispositivo de desbloqueo|manilla/;
const GATE_OPERATOR_RE =
  /gearmotor|gear motor|motorreductor|\boperador|\boperator|automation|automatizaci|\bmotor\b|\bmotores\b/;
const GATE_PART_WEAK_RE =
  /\bchain\b|\brack\b|cremallera|\bcadena\b|\bjoint\b|brazo/;

export function isGatePartDesignation(rawName: string): boolean {
  const name = rawName.toLowerCase();
  if (GATE_PART_STRONG_RE.test(name)) return true;
  if (GATE_OPERATOR_RE.test(name)) return false;
  return GATE_PART_WEAK_RE.test(name);
}

/**
 * Deriva la familia de un producto del catálogo desde su tipo
 * (slug de brand_types) y su nombre. `name` debe venir en minúsculas
 * combinando el nombre ES y EN cuando existan.
 */
export function catalogFamilyOf(
  typeSlug: string | null,
  rawName: string,
): CatalogFamily {
  const slug = (typeSlug ?? "").toLowerCase();
  const name = rawName.toLowerCase();

  if (slug.includes("kit")) return "kit";
  // La designación del nombre manda sobre el tipo cuando el tipo es un
  // cajón genérico: un «Videoportero IP» clasificado en control de
  // acceso (caso real: Epcom ACVP2W-GEN3) ES una estación de puerta.
  if (
    nameHas(name, "monitor interior", "indoor monitor", "estación interior", "estacion interior", "indoor station")
  ) {
    return "indoor_monitor";
  }
  if (
    nameHas(name, "videoportero", "estación de puerta", "estacion de puerta", "door station", "video door", "frente de calle")
  ) {
    return "door_station";
  }
  if (slug.includes("ptz")) return "ptz";
  if (slug.includes("turret")) return "turret";
  if (slug.includes("bullet")) return "bullet";
  if (slug.includes("fisheye") || slug.includes("panoram")) return "fisheye";
  if (slug.includes("domo")) return "dome";
  if (slug.includes("nvr") || slug.includes("dvr")) return "recorder";
  if (slug === "intercomunicadores" || slug === "videoporteros") {
    return nameHas(name, "monitor interior", "indoor monitor", "pantalla interior")
      ? "indoor_monitor"
      : "door_station";
  }
  if (slug === "monitores") return "indoor_monitor";
  if (slug === "operadores-de-porton" || slug === "portones" || slug === "puertas-automaticas" || slug === "estacionamiento" || slug === "persianas") {
    // El tipo CAME «portones» mezcla operadores con sus PIEZAS
    // (cremalleras, cajas de cimentación, desbloqueos, cerraduras,
    // cuadros de control): la designación del nombre manda, como en
    // el resto de la taxonomía. Una pieza designada como tal es un
    // accesorio, no el operador fotografiado cuando un cliente
    // retrata su motor instalado (medido 2026-12-06: la foto de un
    // operador corredizo CAME devolvía primero una caja de
    // cimentación FROG, que es una pieza de acero, no un motor).
    if (isGatePartDesignation(name)) return "accessory";
    return "gate_operator";
  }
  if (slug.includes("barrera")) return "barrier";
  if (slug === "torniquetes") return "turnstile";
  if (slug === "hubs") return "hub";
  if (slug === "sirenas") return "siren";
  if (slug === "botones-de-emergencia") return "panic";
  if (slug === "sensores-de-movimiento") return "motion";
  if (slug === "sensores-de-apertura-y-cristal") {
    return nameHas(name, "cristal", "glass") ? "glassbreak" : "opening";
  }
  if (slug === "detectores-de-incendio") return "smoke";
  if (slug === "sensores-ambientales") {
    if (nameHas(name, "inundación", "inundacion", "fuga", "leak", "flood", "agua")) return "flood";
    if (nameHas(name, "humo", "smoke", "monóxido", "monoxido", " co ")) return "smoke";
    return "environmental";
  }
  if (slug === "alarmas") return alarmFamilyFromName(name);
  if (slug === "teclados-y-controles") {
    if (nameHas(name, "keypad", "teclado")) return "keypad";
    if (nameHas(name, "spacecontrol", "remoto", "transmisor", "llavero", "remote")) return "remote";
    return "keypad";
  }
  if (slug === "control-de-acceso") {
    if (nameHas(name, "remoto", "llavero", "transmisor")) return "remote";
    return "access_control";
  }
  if (slug === "automatizacion") {
    if (nameHas(name, "transmisor", "receptor", "remoto")) return "remote";
    if (nameHas(name, "operador", "motor")) return "gate_operator";
    return "automation";
  }
  if (slug === "redes" || slug === "extensores-poe" || slug === "inyectores-poe") {
    return "network";
  }
  if (slug === "fuentes-de-poder" || slug === "baterias") return "power";
  if (slug === "almacenamiento") return "storage";
  if (slug === "modulos-e-integracion") return "alarm_module";
  if (slug === "repetidores") return "alarm_module";
  if (slug === "servicios") return "service";
  if (
    slug === "accesorios" ||
    slug === "accesorios-varios" ||
    slug === "cajas-de-exterior" ||
    slug === "repuestos" ||
    slug === "dispositivos-electronicos" ||
    slug === "tvcc"
  ) {
    if (
      nameHas(name, "soporte", "montura", "bracket", "mount", "montaje de pared", "wall mount")
    ) {
      return "mount";
    }
    if (nameHas(name, "transmisor", "control remoto", "llavero")) {
      return "remote";
    }
    if (nameHas(name, "cámara", "camara", "camera")) {
      return cameraFamilyFromName(name);
    }
    return "accessory";
  }
  if (
    slug === "hikvision-ip-camara" ||
    slug === "uniview-ip-camara" ||
    slug === "hikvision-camara-analogica" ||
    slug === "serie-acusense" ||
    slug === "serie-colorvu" ||
    slug === "serie-de-doble-luz" ||
    slug === "camaras-interiores" ||
    slug === "camaras-domo"
  ) {
    return cameraFamilyFromName(name);
  }
  return "other";
}

/**
 * Familias de catálogo admisibles para cada familia fotografiada.
 * Las familias "other"/"unknown" no aparecen: sin identificación no
 * hay filtro (la vía visual decide como antes).
 */
export const FAMILY_COMPAT: Partial<Record<PhotoFamily, CatalogFamily[]>> = {
  turret_camera: ["turret"],
  bullet_camera: ["bullet"],
  dome_camera: ["dome"],
  ptz_camera: ["ptz"],
  fisheye_camera: ["fisheye"],
  box_camera: ["box", "camera_generic"],
  camera_kit: ["kit"],
  door_station: ["door_station"],
  indoor_monitor: ["indoor_monitor"],
  motion_detector: ["motion"],
  door_contact: ["opening"],
  glass_break: ["glassbreak", "opening"],
  smoke_detector: ["smoke"],
  flood_detector: ["flood", "environmental"],
  keypad: ["keypad"],
  remote_control: ["remote", "panic"],
  alarm_hub: ["hub"],
  siren: ["siren"],
  recorder: ["recorder"],
  gate_operator: ["gate_operator"],
  barrier: ["barrier"],
  camera_mount: ["mount", "accessory"],
  network_device: ["network"],
  access_control: ["access_control", "turnstile"],
};

/**
 * Marca canónica comparable entre la lectura de visión y el catálogo.
 * «UNV» es Uniview; los sufijos corporativos y la puntuación se
 * ignoran.
 */
export function normalizeBrandKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  if (cleaned === "unv") return "uniview";
  if (cleaned.startsWith("hikvision")) return "hikvision";
  if (cleaned.startsWith("uniview")) return "uniview";
  if (cleaned.startsWith("ajax")) return "ajax";
  if (cleaned.startsWith("epcom")) return "epcom";
  if (cleaned.startsWith("came")) return "came";
  if (cleaned.startsWith("doorking")) return "doorking";
  if (cleaned.startsWith("accesspro")) return "accesspro";
  if (cleaned.startsWith("zkteco")) return "zkteco";
  if (cleaned.startsWith("akuvox")) return "akuvox";
  if (cleaned.startsWith("dnake")) return "dnake";
  if (cleaned.startsWith("ocb")) return "ocb";
  if (cleaned.startsWith("wi tek") || cleaned.startsWith("witek")) return "wi-tek";
  if (cleaned.startsWith("powerline")) return "powerline";
  return cleaned;
}
