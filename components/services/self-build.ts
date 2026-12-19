/**
 * Piezas puras de la vía «Ya sé lo que necesito» (segunda vía de
 * «Arma tu sistema», aprobada por Jose el 2026-12-16): el cliente que
 * CONOCE las referencias de los equipos los busca por modelo, los
 * agrega con cantidad exacta, ve el precio público en vivo y al
 * final compra solo los equipos o pide cotizar la instalación.
 *
 * Este módulo es puro (sin React ni DOM) para poder probarlo por
 * ejecución: borrador persistente, total, aviso de compatibilidad y
 * composición del lead que llega al panel y al correo de Jose.
 *
 * Reglas de Jose que viven aquí:
 * - Precios SOLO públicos reales del catálogo (price_client); el
 *   total en vivo y el total del lead salen de la MISMA suma.
 * - Una versión similar aceptada por el cliente se marca como tal
 *   en la lista y en el lead, con la referencia que él buscaba:
 *   nunca se mezcla como si fuera la referencia exacta (identidad).
 * - El aviso de compatibilidad solo se deriva de datos reales del
 *   catálogo (canales del grabador leídos de su ficha); si el dato
 *   no está, no hay aviso: prohibido inventar.
 */

export type SelfBuildFamily =
  | "camaras"
  | "grabadores"
  | "kits"
  | "discos"
  | "alarmas"
  | "acceso"
  | "accesorios";

export type SelfBuildItem = {
  productId: string;
  sku: string;
  /** Nombre tal como lo vio el cliente en su idioma. */
  name: string;
  brand: string;
  family: SelfBuildFamily;
  /** Precio público unitario real del catálogo al agregarlo. */
  unitPrice: number;
  qty: number;
  imageUrl: string | null;
  /** Canales del grabador según su ficha oficial; null si no consta. */
  channels: number | null;
  /** Variante por defecto del sitio cuando el producto es configurable. */
  variantSku?: string;
  variantOptions?: Record<string, string>;
  /**
   * Referencia que el cliente buscaba cuando aceptó esta versión
   * similar (la exacta no estaba disponible). Sin valor = el
   * producto ES la referencia que el cliente pidió.
   */
  similarTo?: string;
};

export const SELF_BUILD_MAX_ITEMS = 30;
export const SELF_BUILD_MAX_QTY = 99;

/* ---------------- Discos duros por capacidad (tabla de Jose) ---------------- */

/**
 * Los discos duros NO se venden por marca ni por SKU en esta vía
 * (decisión de Jose, 2026-12-16 22:18): los productos de disco
 * suelto del catálogo están desactivados y así se quedan, porque
 * la tienda compra la marca que salga barata en el momento y los
 * precios de disco son muy inestables. Como en los kits, el disco
 * se ofrece POR CAPACIDAD con la tabla de precios de Jose (sin
 * 3 TB y sin 6 TB, igual que en los kits).
 *
 * La línea de disco es una línea de COTIZACIÓN, no un producto:
 * suma al total en vivo y viaja en el lead, la hoja impresa y el
 * historial con su capacidad y su precio, sin marca y sin SKU.
 * En la salida «Comprar solo los equipos» NO entra al carrito
 * (no hay un SKU honesto que agregar): el cliente ve el aviso de
 * que el disco se confirma con la cotización.
 */
export const SELF_BUILD_DISK_OPTIONS: ReadonlyArray<{
  tb: number;
  price: number;
}> = [
  { tb: 1, price: 105 },
  { tb: 2, price: 120 },
  { tb: 4, price: 220 },
  { tb: 8, price: 440 },
  { tb: 10, price: 540 },
  { tb: 12, price: 620 },
  { tb: 16, price: 720 },
];

export type SelfBuildDiskLine = {
  tb: number;
  qty: number;
};

export function diskOptionPrice(tb: number): number | null {
  return SELF_BUILD_DISK_OPTIONS.find((o) => o.tb === tb)?.price ?? null;
}

/** Nombre genérico de la línea de disco: capacidad, sin marca. */
export function diskLineName(tb: number, locale: "es" | "en"): string {
  return locale === "en"
    ? `${tb} TB surveillance hard drive`
    : `Disco duro para videovigilancia de ${tb} TB`;
}

export function selfBuildDisksTotal(disks: SelfBuildDiskLine[]): number {
  const sum = disks.reduce((acc, line) => {
    const price = diskOptionPrice(line.tb);
    return price === null ? acc : acc + price * line.qty;
  }, 0);
  return Math.round(sum * 100) / 100;
}

/** Total en vivo y del lead: productos del catálogo + discos. */
export function selfBuildGrandTotal(
  items: SelfBuildItem[],
  disks: SelfBuildDiskLine[],
): number {
  return (
    Math.round((selfBuildTotal(items) + selfBuildDisksTotal(disks)) * 100) /
    100
  );
}

const FAMILY_VALUES: readonly SelfBuildFamily[] = [
  "camaras",
  "grabadores",
  "kits",
  "discos",
  "alarmas",
  "acceso",
  "accesorios",
];

/* ------------------------------ Dinero ------------------------------ */

export function formatMoney(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Math.round(value * 100) / 100);
}

export function selfBuildTotal(items: SelfBuildItem[]): number {
  return Math.round(
    items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0) * 100,
  ) / 100;
}

/* ---------------- Flujo guiado por pasos (Jose, 2026-12-16 23:04) ---------------- */

/**
 * Reconstrucción pedida por Jose tras entrar él mismo a la página:
 * la vía deja de ser un buscador suelto con pestañas y pasa a ser
 * un flujo GUIADO POR PASOS, hermano del asistente «No sé qué
 * necesito» (misma tarjeta, misma barra Atrás/Continuar, mismo
 * aspecto), pero resolviendo cada paso de equipos con productos
 * exactos por referencia. El orden lo dictó Jose: tipo de lugar,
 * qué vas a armar, y por sistema su secuencia (en cámaras:
 * cantidad, referencias, grabador, almacenamiento, accesorios).
 *
 * Aquí vive la lógica pura del flujo (orden de pasos, ámbito de
 * búsqueda de cada paso y contador de cámaras) para probarla por
 * ejecución; el componente solo la pinta.
 *
 * (La secuencia de acceso por componentes se sumó el 2026-12-17
 * con el mismo patrón; ver SELF_BUILD_ACCESS_STEPS.)
 */

/** Sistemas que esta vía puede armar (el audio sigue fuera). */
export type SelfBuildSystem = "camaras" | "alarmas" | "acceso";

/** Orden fijo de las secuencias cuando se marca más de un sistema. */
export const SELF_BUILD_SYSTEM_ORDER: readonly SelfBuildSystem[] = [
  "camaras",
  "alarmas",
  "acceso",
];

export type SelfBuildStepId =
  | "place"
  | "systems"
  | "cam-count"
  | "cam-pick"
  | "cam-recorder"
  | "cam-storage"
  | "cam-accessories"
  | "alarm-panel"
  | "alarm-contacts"
  | "alarm-motion"
  | "alarm-smoke"
  | "alarm-flood"
  | "alarm-glass"
  | "alarm-keypad"
  | "alarm-siren-indoor"
  | "alarm-siren-outdoor"
  | "alarm-other"
  | "access-controller"
  | "access-readers"
  | "access-locks"
  | "access-exit"
  | "access-credentials"
  | "access-intercom"
  | "access-other"
  | "summary";

/**
 * La secuencia de la alarma por componentes (Jose, 2026-12-17:
 * «Al de la Alarma también le faltan los pasos de los componentes,
 * no está como el de las cámaras de completo. Es un buscador»). La
 * alarma deja de ser un buscador suelto y pasa a tener UN PASO POR
 * COMPONENTE, espejo de la secuencia de cámaras: primero el panel
 * o hub (su «grabador»: el cerebro al que se conecta todo) y
 * después cada componente principal de la lista que el asistente
 * guiado ya usa para la alarma (contactos, movimiento, humo,
 * inundación, rotura de cristal, teclado y las sirenas separadas
 * en interior y exterior, orden de Jose del 2026-12-16 18:40).
 * Cierra «otros componentes» para que ningún producto real de la
 * categoría quede fuera de la vía (repetidores, módulos, controles
 * y botones no son componentes principales, pero se venden).
 */
export const SELF_BUILD_ALARM_STEPS: readonly SelfBuildStepId[] = [
  "alarm-panel",
  "alarm-contacts",
  "alarm-motion",
  "alarm-smoke",
  "alarm-flood",
  "alarm-glass",
  "alarm-keypad",
  "alarm-siren-indoor",
  "alarm-siren-outdoor",
  "alarm-other",
];

/**
 * La secuencia del control de acceso por componentes (Jose,
 * 2026-12-17: «maestros de servicios de control [de acceso],
 * pero revisarlo y que quede parecido a los otros dos»). El
 * acceso era el último buscador suelto de la vía: un solo paso
 * para toda la categoría. Pasa a tener UN PASO POR COMPONENTE,
 * espejo de cámaras y de la alarma: primero la controladora (su
 * «grabador» y su «panel»: el cerebro al que se conecta cada
 * puerta) y después los componentes de una puerta que la tienda
 * vende (lectores y terminales, cerraduras y electroimanes,
 * botones de salida, credenciales) y la intercomunicación, que
 * vive en esta misma categoría (estaciones de puerta y monitores
 * Akuvox, Hikvision y Uniview). Cierra «otros componentes» para
 * que ningún producto real de la categoría quede fuera de la vía
 * (torniquetes, barreras vehiculares, operadores de portón,
 * fuentes, soportes y repuestos no son componentes de puerta,
 * pero se venden).
 */
export const SELF_BUILD_ACCESS_STEPS: readonly SelfBuildStepId[] = [
  "access-controller",
  "access-readers",
  "access-locks",
  "access-exit",
  "access-credentials",
  "access-intercom",
  "access-other",
];

/**
 * La lista de pasos según los sistemas marcados: lugar y sistemas
 * siempre abren; cada sistema marcado aporta su secuencia en el
 * orden fijo (cámaras, alarmas, acceso); el resumen cierra.
 *
 * (Desde el rediseño de pantallas del 2026-12-18 esta lista ya NO
 * es la que navega el cliente: vive `buildSelfBuildSteps` abajo,
 * que devuelve PANTALLAS. La secuencia por componente se conserva
 * aquí porque define el contenido de cada pantalla y el orden de
 * sus secciones.)
 */
export function buildSelfBuildStepSequence(
  systems: readonly SelfBuildSystem[],
): SelfBuildStepId[] {
  const steps: SelfBuildStepId[] = ["place", "systems"];
  if (systems.includes("camaras")) {
    steps.push(
      "cam-count",
      "cam-pick",
      "cam-recorder",
      "cam-storage",
      "cam-accessories",
    );
  }
  if (systems.includes("alarmas")) steps.push(...SELF_BUILD_ALARM_STEPS);
  if (systems.includes("acceso")) steps.push(...SELF_BUILD_ACCESS_STEPS);
  steps.push("summary");
  return steps;
}

/* ------------- Pantallas del formulario (rediseño 2026-12-18) ------------- */

/**
 * Rediseño pedido por Jose (2026-12-18, reiterando una orden
 * anterior que nunca se aplicó): el flujo deja de ser una cadena
 * de 13+ pasos-buscador y pasa a ser un FORMULARIO ASISTIDO por
 * pantallas. Cada pantalla agrupa componentes afines y cada
 * sección muestra sus productos reales para escoger directamente
 * (foto, precio, cantidad) CON su buscador por referencia al lado,
 * en la misma pantalla: «Tipo formulario, cada producto con el
 * buscador al lado». Nada de pasos que sean solo un buscador vacío.
 *
 * Las pantallas conservan la maquinaria de siempre (historial por
 * paso, borrador, tira «Tu sistema», resumen y cotización): lo que
 * cambia es cuántas pantallas hay y qué contiene cada una. Con
 * solo alarmas el recorrido pasa de 13 pasos a 6 pantallas; con
 * los tres sistemas, de 25 a 10.
 */
export type SelfBuildScreenId =
  | "place"
  | "systems"
  | "cam-cameras"
  | "cam-equipment"
  | "alarm-core"
  | "alarm-sensors"
  | "alarm-alerts"
  | "access-door"
  | "access-extra"
  | "summary";

/**
 * Secciones de productos de cada pantalla de equipos, en orden.
 * Cada sección es un paso de equipos de siempre (su buscador y su
 * filtro viven en SELF_BUILD_STEP_SEARCH) convertido en bloque del
 * formulario: productos visibles para escoger + su buscador por
 * referencia al lado. La pantalla de cámaras abre con el contador
 * de cantidad y la de equipo de cámaras incluye el bloque de
 * almacenamiento entre el grabador y los accesorios; esos dos
 * bloques no son secciones de productos y los pinta el componente.
 */
export const SELF_BUILD_SCREEN_SECTIONS: Partial<
  Record<SelfBuildScreenId, readonly SelfBuildPickStepId[]>
> = {
  "cam-cameras": ["cam-pick"],
  "cam-equipment": ["cam-recorder", "cam-accessories"],
  "alarm-core": ["alarm-panel", "alarm-contacts", "alarm-motion"],
  "alarm-sensors": ["alarm-smoke", "alarm-flood", "alarm-glass"],
  "alarm-alerts": [
    "alarm-keypad",
    "alarm-siren-indoor",
    "alarm-siren-outdoor",
    "alarm-other",
  ],
  "access-door": [
    "access-controller",
    "access-readers",
    "access-locks",
    "access-exit",
  ],
  "access-extra": ["access-credentials", "access-intercom", "access-other"],
};

/** Pantallas del recorrido según los sistemas marcados. */
export function buildSelfBuildSteps(
  systems: readonly SelfBuildSystem[],
): SelfBuildScreenId[] {
  const screens: SelfBuildScreenId[] = ["place", "systems"];
  if (systems.includes("camaras")) {
    screens.push("cam-cameras", "cam-equipment");
  }
  if (systems.includes("alarmas")) {
    screens.push("alarm-core", "alarm-sensors", "alarm-alerts");
  }
  if (systems.includes("acceso")) {
    screens.push("access-door", "access-extra");
  }
  screens.push("summary");
  return screens;
}

/** Pasos que se resuelven buscando productos por referencia. */
export type SelfBuildPickStepId =
  | "cam-pick"
  | "cam-recorder"
  | "cam-accessories"
  | "alarm-panel"
  | "alarm-contacts"
  | "alarm-motion"
  | "alarm-smoke"
  | "alarm-flood"
  | "alarm-glass"
  | "alarm-keypad"
  | "alarm-siren-indoor"
  | "alarm-siren-outdoor"
  | "alarm-other"
  | "access-controller"
  | "access-readers"
  | "access-locks"
  | "access-exit"
  | "access-credentials"
  | "access-intercom"
  | "access-other";

/**
 * Componente de alarma al que pertenece un producto de la
 * categoría. «siren» es la sirena sin marca de interior/exterior
 * en su nombre (una sirena cableada sirve en ambos sitios): se
 * ofrece en los DOS pasos de sirena. «other» recoge lo que no es
 * componente principal (repetidores, módulos, controles, botones).
 */
export type SelfBuildAlarmComponent =
  | "panel"
  | "contacts"
  | "motion"
  | "smoke"
  | "flood"
  | "glass"
  | "keypad"
  | "siren-indoor"
  | "siren-outdoor"
  | "siren"
  | "other";

/** Normaliza para clasificar: minúsculas y sin acentos. */
function normalizeForClassify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Palabras de tipo de cada componente, tomadas de los nombres
 * REALES del catálogo de alarmas (Ajax, Hikvision AX PRO,
 * Honeywell y Epcom, revisados producto a producto el
 * 2026-12-17): la categoría Alarmas no usa subcategorías, así que
 * el paso filtra por las palabras de tipo que los propios nombres
 * usan, igual que la pestaña de accesorios del API filtra por sus
 * palabras de tipo. Es un filtro de presentación sobre datos
 * reales, no una clasificación inventada: lo que no calza con
 * ningún componente cae en «otros componentes», nunca se pierde.
 * El orden de las reglas manda: primero lo más específico (un
 * detector PIR «con rotura de cristal» es de movimiento, porque
 * su nombre manda por el PIR; el de cristal puro no trae PIR).
 */
const ALARM_COMPONENT_RULES: readonly {
  component: Exclude<SelfBuildAlarmComponent, "siren" | "other">;
  words: readonly string[];
}[] = [
  {
    component: "panel",
    words: [
      "panel de alarma",
      "panel de control",
      "kit de alarma",
      "kit de panel",
      "ds-pwa",
    ],
  },
  { component: "keypad", words: ["keypad", "teclado"] },
  {
    component: "siren-outdoor",
    words: ["streetsiren", "street siren", "sirena exterior", "outdoor siren"],
  },
  {
    component: "siren-indoor",
    words: ["homesiren", "home siren", "sirena interior", "sirena interna", "indoor siren"],
  },
  {
    component: "flood",
    words: [
      "leaksprotect",
      "waterstop",
      "inundacion",
      "fuga de agua",
      "water leak",
      "detector de agua",
      "sensor de agua",
    ],
  },
  {
    component: "smoke",
    words: [
      "fireprotect",
      "detector de humo",
      "smoke detector",
      "detector termico",
      "detector de calor",
      "monoxido",
      "heat detector",
      "detector multicriterio",
    ],
  },
  {
    component: "motion",
    words: [
      "motionprotect",
      "motioncam",
      "combiprotect",
      "dualcurtain",
      "detector de movimiento",
      "detector pir",
      "pir detector",
      "detector de doble tecnologia",
      "motion sensor",
      "motion detector",
      "ds-pdc",
      "ds-pdtt",
    ],
  },
  {
    component: "contacts",
    words: [
      "doorprotect",
      "contacto magnetico",
      "magnetic contact",
      "sensor de apertura",
      "door contact",
      "contacto de puerta",
    ],
  },
];

/** Palabras de sirena sin sitio marcado (sirve en interior y exterior). */
const ALARM_GENERIC_SIREN_WORDS: readonly string[] = [
  "sirena",
  "siren",
  "estroboscopica",
  "strobe",
  "bocina",
  "sounder",
];

/**
 * Clasifica un producto de alarma por su nombre y su referencia.
 * El «hub» de Ajax se detecta como palabra suelta (ningún otro
 * producto de la categoría lo trae). La rotura de cristal solo
 * manda si el producto NO es un detector de movimiento con esa
 * función extra (los que la traen se nombran por el PIR).
 */
export function classifyAlarmComponent(product: {
  name: string;
  sku: string;
}): SelfBuildAlarmComponent {
  const text = normalizeForClassify(`${product.name} ${product.sku}`);
  if (/\bhub\b/.test(text)) return "panel";
  const motionLed =
    text.includes("pir") ||
    text.includes("movimiento") ||
    text.includes("motion");
  const isGlass =
    text.includes("glassprotect") ||
    ((text.includes("rotura de cristal") || text.includes("glass break")) &&
      !motionLed);
  if (isGlass) return "glass";
  for (const rule of ALARM_COMPONENT_RULES) {
    if (rule.words.some((word) => text.includes(word))) {
      return rule.component;
    }
  }
  if (ALARM_GENERIC_SIREN_WORDS.some((word) => text.includes(word))) {
    return "siren";
  }
  return "other";
}

/** ¿El producto pertenece al componente que el paso está armando? */
export function alarmComponentMatchesStep(
  productComponent: SelfBuildAlarmComponent,
  stepComponent: SelfBuildAlarmComponent,
): boolean {
  if (productComponent === stepComponent) return true;
  // La sirena sin sitio marcado se ofrece en los dos pasos de sirena.
  if (
    productComponent === "siren" &&
    (stepComponent === "siren-indoor" || stepComponent === "siren-outdoor")
  ) {
    return true;
  }
  return false;
}

/**
 * Componente de control de acceso al que pertenece un producto
 * de la categoría. Sin solapamientos entre pasos (ningún
 * componente se ofrece en dos pasos, a diferencia de la sirena
 * de la alarma): cada producto cae en UN componente o en
 * «other».
 */
export type SelfBuildAccessComponent =
  | "controller"
  | "readers"
  | "locks"
  | "exit"
  | "credentials"
  | "intercom"
  | "other";

/** Torniquetes y barreras peatonales: no son componentes de puerta. */
const ACCESS_TURNGATE_WORDS: readonly string[] = [
  "torniquete",
  "swing barrier",
  "barrera oscilante",
  "barrera peatonal",
];

/**
 * Palabras de tipo de la intercomunicación, que en este catálogo
 * vive DENTRO de la categoría de control de acceso (Akuvox,
 * Hikvision, Uniview y los paneles de entrada CAME BPT/Thangram).
 * Va ANTES que lectores y controladora: la estación de puerta que
 * trae lector de tarjetas sigue siendo la estación de puerta, y
 * la fuente «para sistemas de intercomunicadores» es de
 * intercomunicación, no la controladora del acceso.
 */
const ACCESS_INTERCOM_WORDS: readonly string[] = [
  "estacion de puerta",
  "door station",
  "estacion interior",
  "monitor interior",
  "indoor station",
  "intercomunicador",
  "intercom",
  "videoportero",
  "panel de entrada",
  "placa de entrada",
  "panel de audio",
  "panel delantero",
  "thangram",
  "doorbell",
];

const ACCESS_LOCK_WORDS: readonly string[] = [
  "cerradura",
  "electroiman",
  "maglock",
  "contrachapa",
  "contra chapa",
];

const ACCESS_EXIT_WORDS: readonly string[] = [
  "boton de salida",
  "boton pulsador",
  "boton de emergencia",
  "boton de acceso",
  "exit button",
];

/**
 * Palabras de credencial: SOLO las formas que nombran la
 * credencial misma. «Tarjeta» a secas NO vale: las tarjetas de
 * control de las barreras y los operadores (CAME, DoorKing) son
 * placas electrónicas, no credenciales, y caen en «otros».
 */
const ACCESS_CREDENTIAL_WORDS: readonly string[] = [
  "tarjeta de proximidad",
  "tarjetas de proximidad",
  "tarjeta uhf",
  "tarjetas pvc",
  "tarjeta magnetica",
  "tarjeta mifare",
  "tarjeta de acceso",
  "llavero",
  "keyfob",
  "key fob",
  "tag uhf",
  "portatarjetas",
  "ajax pass",
  "ajax tag",
];

/**
 * Clasifica un producto de control de acceso por su nombre y su
 * referencia, con las palabras de tipo que los propios nombres
 * REALES del catálogo usan (revisados producto a producto el
 * 2026-12-17 sobre los 1,018 activos de la categoría: AccessPRO,
 * Akuvox, CAME, DoorKing, HID, Hikvision, OCB, Uniview y
 * ZKTeco). Igual que en la alarma: es un filtro de presentación
 * sobre datos reales, no una clasificación inventada; lo que no
 * calza con ningún componente cae en «otros componentes», nunca
 * se pierde. El orden de las reglas manda:
 * - El torniquete se aparta primero: sus pedestales traen lector
 *   y «cerradura de llave» en el nombre y no son de ningún paso
 *   de puerta.
 * - La controladora cede ante dos nombres que mandan por otra
 *   palabra: el «lector controlador» se nombra por el lector, y
 *   el controlador «de portón» es del operador vehicular.
 * - En lectores, el «tablero terminal» de los soportes CAME no
 *   es una terminal, y el «teclado» suelto solo vale fuera de
 *   los módulos y adaptadores de intercomunicación.
 */
export function classifyAccessComponent(product: {
  name: string;
  sku: string;
}): SelfBuildAccessComponent {
  const text = normalizeForClassify(`${product.name} ${product.sku}`);
  if (ACCESS_TURNGATE_WORDS.some((word) => text.includes(word))) {
    return "other";
  }
  if (ACCESS_INTERCOM_WORDS.some((word) => text.includes(word))) {
    return "intercom";
  }
  const isController =
    (text.includes("controlador") || text.includes("controller")) &&
    !text.includes("porton") &&
    !text.includes("lector controlador");
  if (isController) return "controller";
  if (ACCESS_LOCK_WORDS.some((word) => text.includes(word))) {
    return "locks";
  }
  if (ACCESS_EXIT_WORDS.some((word) => text.includes(word))) {
    return "exit";
  }
  const isReader =
    text.includes("lector") ||
    text.includes("reader") ||
    text.includes("keypad") ||
    text.includes("teclado de control de acceso") ||
    text.includes("teclado wiegand") ||
    (text.includes("terminal") && !text.includes("tablero terminal")) ||
    (text.includes("teclado") &&
      !text.includes("modulo") &&
      !text.includes("adaptador"));
  if (isReader) return "readers";
  if (ACCESS_CREDENTIAL_WORDS.some((word) => text.includes(word))) {
    return "credentials";
  }
  return "other";
}

/** ¿El producto pertenece al componente que el paso está armando? */
export function accessComponentMatchesStep(
  productComponent: SelfBuildAccessComponent,
  stepComponent: SelfBuildAccessComponent,
): boolean {
  return productComponent === stepComponent;
}

/**
 * Ámbito de búsqueda de cada paso de equipos: el buscador del paso
 * solo puede traer productos de SU familia (en el paso de cámaras
 * también valen los kits, que son sistemas de cámaras; el contador
 * de cantidad solo cuenta cámaras sueltas). El ámbito «camaras»
 * del API cubre cámaras, grabadores, kits y almacenamiento, y el
 * filtro por familia deja el paso en lo suyo. Los pasos de alarma
 * añaden su componente: dentro de la familia alarmas, el paso solo
 * deja los productos de SU componente. Los de control de acceso
 * igual: dentro de la familia acceso, cada paso solo deja los
 * productos de SU componente.
 */
export const SELF_BUILD_STEP_SEARCH: Record<
  SelfBuildPickStepId,
  {
    scope: "all" | "camaras" | "alarmas" | "acceso";
    families: readonly SelfBuildFamily[];
    alarmComponent?: SelfBuildAlarmComponent;
    accessComponent?: SelfBuildAccessComponent;
  }
> = {
  "cam-pick": { scope: "camaras", families: ["camaras", "kits"] },
  "cam-recorder": { scope: "camaras", families: ["grabadores"] },
  "cam-accessories": { scope: "all", families: ["accesorios"] },
  "alarm-panel": { scope: "alarmas", families: ["alarmas"], alarmComponent: "panel" },
  "alarm-contacts": { scope: "alarmas", families: ["alarmas"], alarmComponent: "contacts" },
  "alarm-motion": { scope: "alarmas", families: ["alarmas"], alarmComponent: "motion" },
  "alarm-smoke": { scope: "alarmas", families: ["alarmas"], alarmComponent: "smoke" },
  "alarm-flood": { scope: "alarmas", families: ["alarmas"], alarmComponent: "flood" },
  "alarm-glass": { scope: "alarmas", families: ["alarmas"], alarmComponent: "glass" },
  "alarm-keypad": { scope: "alarmas", families: ["alarmas"], alarmComponent: "keypad" },
  "alarm-siren-indoor": { scope: "alarmas", families: ["alarmas"], alarmComponent: "siren-indoor" },
  "alarm-siren-outdoor": { scope: "alarmas", families: ["alarmas"], alarmComponent: "siren-outdoor" },
  "alarm-other": { scope: "alarmas", families: ["alarmas"], alarmComponent: "other" },
  "access-controller": { scope: "acceso", families: ["acceso"], accessComponent: "controller" },
  "access-readers": { scope: "acceso", families: ["acceso"], accessComponent: "readers" },
  "access-locks": { scope: "acceso", families: ["acceso"], accessComponent: "locks" },
  "access-exit": { scope: "acceso", families: ["acceso"], accessComponent: "exit" },
  "access-credentials": { scope: "acceso", families: ["acceso"], accessComponent: "credentials" },
  "access-intercom": { scope: "acceso", families: ["acceso"], accessComponent: "intercom" },
  "access-other": { scope: "acceso", families: ["acceso"], accessComponent: "other" },
};

/**
 * Deja en la lista solo los productos del paso: primero por
 * familia y, en los pasos de alarma y de control de acceso,
 * también por componente (el paso de contactos no puede traer un
 * hub, como el de grabador no puede traer una cámara ni el de
 * cerraduras una controladora).
 */
export function filterProductsForStep<
  T extends { family: SelfBuildFamily; name: string; sku: string },
>(
  products: readonly T[],
  step: SelfBuildPickStepId,
): T[] {
  const config = SELF_BUILD_STEP_SEARCH[step];
  const byFamily = products.filter((p) => config.families.includes(p.family));
  if (config.alarmComponent) {
    return byFamily.filter((p) =>
      alarmComponentMatchesStep(
        classifyAlarmComponent(p),
        config.alarmComponent as SelfBuildAlarmComponent,
      ),
    );
  }
  if (config.accessComponent) {
    return byFamily.filter((p) =>
      accessComponentMatchesStep(
        classifyAccessComponent(p),
        config.accessComponent as SelfBuildAccessComponent,
      ),
    );
  }
  return byFamily;
}

/**
 * Contador del paso de cámaras: cuántas cámaras sueltas lleva el
 * cliente contra la cantidad que declaró. Los kits NO cuentan
 * como cámaras sueltas (su cantidad de cámaras es otra cosa) y una
 * cantidad declarada de 0 o ausente significa «sin meta»: el
 * contador informa, nunca bloquea.
 */
export function selfBuildCameraProgress(
  items: SelfBuildItem[],
  declaredCount: number | null,
): { chosen: number; declared: number | null } {
  const chosen = items
    .filter((i) => i.family === "camaras")
    .reduce((sum, i) => sum + i.qty, 0);
  const declared =
    typeof declaredCount === "number" && declaredCount > 0
      ? Math.floor(declaredCount)
      : null;
  return { chosen, declared };
}

/* ------------------------- Borrador persistente ------------------------ */

export const SELF_BUILD_DRAFT_KEY = "self-build-draft-v1";

export type SelfBuildDraft = {
  items: SelfBuildItem[];
  /** Líneas de disco por capacidad (tabla de Jose, sin SKU). */
  disks: SelfBuildDiskLine[];
  /** Puerta de autoselección aceptada en esta sesión. */
  gatePassed: boolean;
  /** Paso actual del flujo guiado (índice sobre buildSelfBuildSteps). */
  stepIndex: number;
  /** ¿El cliente ya eligió casa/negocio en el paso 1 del flujo? */
  placeChosen: boolean;
  /** Sistemas marcados en el paso 2, en el orden fijo de la vía. */
  systems: SelfBuildSystem[];
  /** Cantidad de cámaras declarada en su paso; null = sin declarar. */
  cameraCount: number | null;
  /** Marcó «Lo defino al elegirlas» en el paso de cantidad. */
  cameraCountSkipped: boolean;
  /** Elección del paso de almacenamiento cuando no hay línea de disco. */
  storageChoice: "none" | "have" | null;
  /** Datos del formulario de cotización: se guardan como en el asistente, para no perderlos al salir y volver. */
  name: string;
  phone: string;
  email: string;
  city: string;
  propertyType: "residencial" | "comercial";
  message: string;
  smsConsent: boolean;
};

export function createEmptySelfBuildDraft(): SelfBuildDraft {
  return {
    items: [],
    disks: [],
    gatePassed: false,
    stepIndex: 0,
    placeChosen: false,
    systems: [],
    cameraCount: null,
    cameraCountSkipped: false,
    storageChoice: null,
    name: "",
    phone: "",
    email: "",
    city: "",
    propertyType: "residencial",
    message: "",
    smsConsent: false,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asString(v: unknown, max = 300): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function asPrice(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

function sanitizeItem(raw: unknown): SelfBuildItem | null {
  if (!isRecord(raw)) return null;
  const productId = asString(raw.productId, 80);
  const sku = asString(raw.sku, 120);
  if (!productId || !sku) return null;
  const qtyRaw = typeof raw.qty === "number" ? Math.floor(raw.qty) : 0;
  const qty = Math.min(Math.max(qtyRaw, 1), SELF_BUILD_MAX_QTY);
  const family = FAMILY_VALUES.includes(raw.family as SelfBuildFamily)
    ? (raw.family as SelfBuildFamily)
    : "accesorios";
  const channels =
    typeof raw.channels === "number" &&
    Number.isFinite(raw.channels) &&
    raw.channels >= 1 &&
    raw.channels <= 256
      ? Math.floor(raw.channels)
      : null;
  const item: SelfBuildItem = {
    productId,
    sku,
    name: asString(raw.name, 300) || sku,
    brand: asString(raw.brand, 120),
    family,
    unitPrice: asPrice(raw.unitPrice),
    qty,
    imageUrl: typeof raw.imageUrl === "string" ? raw.imageUrl.slice(0, 600) : null,
    channels,
  };
  if (typeof raw.variantSku === "string" && raw.variantSku.trim() !== "") {
    item.variantSku = raw.variantSku.slice(0, 120);
    if (isRecord(raw.variantOptions)) {
      const options: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw.variantOptions)) {
        if (typeof v === "string" && v.trim() !== "") {
          options[k.slice(0, 40)] = v.slice(0, 80);
        }
      }
      if (Object.keys(options).length > 0) item.variantOptions = options;
    }
  }
  if (typeof raw.similarTo === "string" && raw.similarTo.trim() !== "") {
    item.similarTo = raw.similarTo.slice(0, 120);
  }
  return item;
}

export function serializeSelfBuildDraft(draft: SelfBuildDraft): string {
  return JSON.stringify(draft);
}

/**
 * Parsea y valida el borrador guardado. Cada ítem se valida por
 * separado: uno corrupto no tira el resto de la lista.
 */
export function parseSelfBuildDraft(raw: string | null): SelfBuildDraft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const items: SelfBuildItem[] = [];
  if (Array.isArray(data.items)) {
    for (const entry of data.items) {
      const item = sanitizeItem(entry);
      if (item) items.push(item);
      if (items.length >= SELF_BUILD_MAX_ITEMS) break;
    }
  }
  const disks: SelfBuildDiskLine[] = [];
  if (Array.isArray(data.disks)) {
    for (const entry of data.disks) {
      if (!isRecord(entry)) continue;
      const tb = typeof entry.tb === "number" ? Math.floor(entry.tb) : 0;
      if (diskOptionPrice(tb) === null) continue;
      if (disks.some((d) => d.tb === tb)) continue;
      const qtyRaw = typeof entry.qty === "number" ? Math.floor(entry.qty) : 0;
      disks.push({
        tb,
        qty: Math.min(Math.max(qtyRaw, 1), SELF_BUILD_MAX_QTY),
      });
    }
  }
  const systems: SelfBuildSystem[] = [];
  if (Array.isArray(data.systems)) {
    for (const value of SELF_BUILD_SYSTEM_ORDER) {
      if (data.systems.includes(value)) systems.push(value);
    }
  }
  const stepIndexRaw =
    typeof data.stepIndex === "number" ? Math.floor(data.stepIndex) : 0;
  const cameraCountRaw =
    typeof data.cameraCount === "number" ? Math.floor(data.cameraCount) : null;
  return {
    items,
    disks,
    gatePassed: data.gatePassed === true,
    // Tope holgado sobre el máximo real de pasos (2 + 5 de cámaras
    // + 10 de alarma + 7 de acceso + resumen = 25 desde que el
    // acceso tiene sus pasos por componente, 2026-12-17).
    stepIndex: Math.min(Math.max(stepIndexRaw, 0), 30),
    placeChosen: data.placeChosen === true,
    systems,
    cameraCount:
      cameraCountRaw !== null && cameraCountRaw >= 1 && cameraCountRaw <= 99
        ? cameraCountRaw
        : null,
    cameraCountSkipped: data.cameraCountSkipped === true,
    storageChoice:
      data.storageChoice === "none" || data.storageChoice === "have"
        ? data.storageChoice
        : null,
    name: asString(data.name, 100),
    phone: asString(data.phone, 40),
    email: asString(data.email, 160),
    city: asString(data.city, 80),
    propertyType: data.propertyType === "comercial" ? "comercial" : "residencial",
    message: asString(data.message, 1200),
    smsConsent: data.smsConsent === true,
  };
}

/* --------------------------- Compatibilidad --------------------------- */

/**
 * Aviso SUAVE de capacidad: cámaras sueltas agregadas contra la
 * capacidad total de los grabadores agregados. Solo se calcula si
 * TODOS los grabadores de la lista traen su número de canales de la
 * ficha oficial; con un solo grabador sin dato, no hay aviso (el
 * dato no se puede derivar con certeza y no se inventa).
 */
export function selfBuildCapacityWarning(
  items: SelfBuildItem[],
): { cameras: number; capacity: number } | null {
  const recorders = items.filter((i) => i.family === "grabadores");
  if (recorders.length === 0) return null;
  if (recorders.some((i) => i.channels === null)) return null;
  const capacity = recorders.reduce(
    (sum, i) => sum + (i.channels ?? 0) * i.qty,
    0,
  );
  const cameras = items
    .filter((i) => i.family === "camaras")
    .reduce((sum, i) => sum + i.qty, 0);
  if (capacity <= 0 || cameras <= capacity) return null;
  return { cameras, capacity };
}

/* ------------------------------ Búsqueda ------------------------------ */

/** Normaliza una referencia para comparar modelos: mayúsculas sin separadores. */
export function normalizeReference(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * ¿Lo escrito parece una referencia completa (un solo token con
 * letras y números, como DS-2CD2143G0-I o HUB2PLUS)? Solo entonces
 * los resultados que no son la referencia exacta se presentan como
 * «versión similar»: con una búsqueda parcial no hay un «este
 * modelo» del que hablar.
 */
export function looksLikeReference(query: string): boolean {
  const trimmed = query.trim();
  if (trimmed.length < 5 || /\s/.test(trimmed)) return false;
  return /[A-Za-z]/.test(trimmed) && /[0-9]/.test(trimmed);
}

/**
 * Diferencia clave derivable entre la referencia buscada y una
 * versión similar: los canales del grabador, cuando la ficha de
 * AMBOS los documenta. Cualquier otro caso devuelve null y la
 * tarjeta se queda con su nombre real, que ya dice lo que es.
 */
export function similarChannelDifference(
  wanted: { channels: number | null },
  similar: { channels: number | null },
): { wantedChannels: number; similarChannels: number } | null {
  if (
    wanted.channels !== null &&
    similar.channels !== null &&
    wanted.channels !== similar.channels
  ) {
    return {
      wantedChannels: wanted.channels,
      similarChannels: similar.channels,
    };
  }
  return null;
}

/* ------------------------------ El lead ------------------------------ */

export type SelfBuildLeadInput = {
  items: SelfBuildItem[];
  /** Líneas de disco por capacidad: viajan sin SKU ni marca. */
  disks?: SelfBuildDiskLine[];
  propertyType: "residencial" | "comercial";
  city: string;
  /** Mensaje libre del cliente, ya limpio de caracteres inseguros. */
  customerMessage: string;
  /** Referencia que el cliente no encontró y pide cotizar (modo «no lo encuentro»). */
  missingReference?: string;
};

export type SelfBuildLead = {
  subject: string;
  /** Valor del selector de servicio del esquema vigente. */
  service: "camaras" | "alarmas" | "control-acceso" | "otro";
  message: string;
  total: number;
};

/**
 * Servicio del lead: el sistema de cámaras completo (cámaras,
 * grabadores, kits y discos son UN sistema) → «camaras»; solo
 * alarmas → «alarmas»; solo acceso → «control-acceso»; mezcla de
 * sistemas distintos → «otro».
 */
export function selfBuildLeadService(
  items: SelfBuildItem[],
  disks: SelfBuildDiskLine[] = [],
): SelfBuildLead["service"] {
  // Solo discos (de un grabador): es un sistema de cámaras.
  if (items.length === 0 && disks.length > 0) return "camaras";
  const families = new Set(items.map((i) => i.family));
  const cameraSystem = ["camaras", "grabadores", "kits", "discos"];
  if (
    families.size > 0 &&
    [...families].every((f) => cameraSystem.includes(f))
  ) {
    return "camaras";
  }
  if (families.size === 1 && families.has("alarmas")) return "alarmas";
  if (families.size === 1 && families.has("acceso")) return "control-acceso";
  return "otro";
}

function truncateName(name: string, max = 90): string {
  const clean = name.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Compone el lead de «Cotizar la instalación» (y el de la
 * referencia no encontrada) con los valores completos: por producto
 * referencia, nombre, cantidad exacta, precio unitario público y
 * subtotal; al final, el total de equipos. Las versiones similares
 * van marcadas con la referencia que el cliente buscaba. El cuerpo
 * se compone en el idioma del cliente, como el asunto.
 */
export function composeSelfBuildLead(
  input: SelfBuildLeadInput,
  locale: "es" | "en",
): SelfBuildLead {
  const en = locale === "en";
  const disks = input.disks ?? [];
  const total = selfBuildGrandTotal(input.items, disks);
  const lines: string[] = [];

  if (input.missingReference) {
    lines.push(
      en
        ? "Request from “I know what I need” (Build your system with catalog products)."
        : "Solicitud desde «Ya sé lo que necesito» (Arma tu sistema con productos del catálogo).",
    );
    lines.push(
      en
        ? `Reference the customer looked for and is NOT in the catalog: ${input.missingReference}. They ask us to quote it.`
        : `Referencia que el cliente buscó y NO está en el catálogo: ${input.missingReference}. Pide que se la coticen.`,
    );
  } else {
    lines.push(
      en
        ? "Request from “I know what I need” (Build your system with catalog products): the customer asks for an installation quote for this exact equipment list."
        : "Solicitud desde «Ya sé lo que necesito» (Arma tu sistema con productos del catálogo): el cliente pide cotizar la instalación de esta lista exacta de equipos.",
    );
  }
  lines.push(
    en
      ? `Property type: ${input.propertyType === "comercial" ? "Business" : "Residential"}`
      : `Tipo de propiedad: ${input.propertyType === "comercial" ? "Comercial" : "Residencial"}`,
  );
  lines.push(en ? `City: ${input.city}` : `Ciudad: ${input.city}`);

  if (input.items.length > 0 || disks.length > 0) {
    lines.push(en ? "Equipment chosen by the customer:" : "Equipos elegidos por el cliente:");
    for (const item of input.items) {
      const subtotal = Math.round(item.unitPrice * item.qty * 100) / 100;
      let line = `- ${item.sku} · ${truncateName(item.name)} × ${item.qty} · ${formatMoney(item.unitPrice)} ${en ? "each" : "c/u"} · ${en ? "Subtotal" : "Subtotal"} ${formatMoney(subtotal)}`;
      if (item.variantSku) {
        line += en
          ? ` · Store default configuration (${item.variantSku})`
          : ` · Configuración por defecto de la tienda (${item.variantSku})`;
      }
      if (item.similarTo) {
        line += en
          ? ` · SIMILAR VERSION offered: the customer asked for reference ${item.similarTo}, which is not available`
          : ` · VERSIÓN SIMILAR ofrecida: el cliente pidió la referencia ${item.similarTo}, que no está disponible`;
      }
      lines.push(line);
    }
    for (const disk of disks) {
      const price = diskOptionPrice(disk.tb);
      if (price === null) continue;
      const subtotal = Math.round(price * disk.qty * 100) / 100;
      lines.push(
        `- ${diskLineName(disk.tb, locale)} × ${disk.qty} · ${formatMoney(price)} ${en ? "each" : "c/u"} · Subtotal ${formatMoney(subtotal)}`,
      );
    }
    lines.push(
      en
        ? `Equipment total: ${formatMoney(total)}`
        : `Total de equipos: ${formatMoney(total)}`,
    );
    lines.push(
      en
        ? "Installation: pending quote (not included in the equipment total)."
        : "Instalación: pendiente de cotización (no incluida en el total de equipos).",
    );
  }

  if (input.customerMessage) {
    lines.push(
      en
        ? `Customer message: ${input.customerMessage}`
        : `Mensaje del cliente: ${input.customerMessage}`,
    );
  }

  const subject = input.missingReference
    ? en
      ? "I know what I need: reference to quote"
      : "Ya sé lo que necesito: referencia por cotizar"
    : en
      ? "I know what I need: installation quote"
      : "Ya sé lo que necesito: cotizar instalación";

  return {
    subject,
    service: selfBuildLeadService(input.items, disks),
    message: lines.join("\n"),
    total,
  };
}

/* --------------------- Hoja de cotización y compartir --------------------- */

export type QuoteSheetRow = {
  sku: string;
  name: string;
  qty: number;
  unitPrice: number;
  subtotal: number;
  variantSku?: string;
  /** Referencia pedida por el cliente cuando esta fila es versión similar. */
  similarTo?: string;
};

/**
 * Filas de la hoja de cotización impresa: los mismos valores
 * públicos de la pantalla (referencia, nombre, cantidad exacta,
 * precio unitario público y subtotal), con la versión similar
 * marcada también en papel. Nada de precios de compañía ni datos
 * internos: la hoja es un documento para el cliente.
 */
export function quoteSheetRows(
  items: SelfBuildItem[],
  disks: SelfBuildDiskLine[] = [],
  locale: "es" | "en" = "es",
): QuoteSheetRow[] {
  const rows: QuoteSheetRow[] = items.map((item) => ({
    sku: item.sku,
    name: item.name,
    qty: item.qty,
    unitPrice: item.unitPrice,
    subtotal: Math.round(item.unitPrice * item.qty * 100) / 100,
    ...(item.variantSku ? { variantSku: item.variantSku } : {}),
    ...(item.similarTo ? { similarTo: item.similarTo } : {}),
  }));
  for (const disk of disks) {
    const price = diskOptionPrice(disk.tb);
    if (price === null) continue;
    rows.push({
      // Sin SKU: el disco es por capacidad, no un producto.
      sku: "",
      name: diskLineName(disk.tb, locale),
      qty: disk.qty,
      unitPrice: price,
      subtotal: Math.round(price * disk.qty * 100) / 100,
    });
  }
  return rows;
}

/**
 * Resumen en texto plano para compartir por WhatsApp (el botón
 * solo abre el enlace wa.me con el texto listo; lo envía la
 * persona, nunca se manda solo).
 */
export function composeSelfBuildShareText(
  items: SelfBuildItem[],
  locale: "es" | "en",
  disks: SelfBuildDiskLine[] = [],
): string {
  const en = locale === "en";
  const lines: string[] = [
    en
      ? "Quote — Global Computers USA"
      : "Cotización — Global Computers USA",
  ];
  for (const item of items) {
    const subtotal = Math.round(item.unitPrice * item.qty * 100) / 100;
    let line = `- ${item.sku} · ${truncateName(item.name, 70)} × ${item.qty} — ${formatMoney(subtotal)}`;
    if (item.similarTo) {
      line += en
        ? ` (similar version; the requested reference ${item.similarTo} is not available)`
        : ` (versión similar; la referencia pedida ${item.similarTo} no está disponible)`;
    }
    lines.push(line);
  }
  for (const disk of disks) {
    const price = diskOptionPrice(disk.tb);
    if (price === null) continue;
    const subtotal = Math.round(price * disk.qty * 100) / 100;
    lines.push(
      `- ${diskLineName(disk.tb, locale)} × ${disk.qty} — ${formatMoney(subtotal)}`,
    );
  }
  lines.push(
    en
      ? `Equipment total: ${formatMoney(selfBuildGrandTotal(items, disks))}`
      : `Total de equipos: ${formatMoney(selfBuildGrandTotal(items, disks))}`,
  );
  lines.push(
    en
      ? "Installation is quoted separately."
      : "La instalación se cotiza por separado.",
  );
  return lines.join("\n");
}

/* ------------- Historial: leer de vuelta un lead ya guardado ------------- */

/**
 * Asuntos con los que esta vía guarda sus leads en contact_messages
 * (ES y EN). El historial del cliente («Mis presupuestos
 * solicitados») filtra por estos prefijos y por su correo: ese es
 * el enlace cuenta↔lead que el sistema ya soporta, sin columnas
 * nuevas.
 */
export const SELF_BUILD_LEAD_SUBJECT_PREFIXES = [
  "Ya sé lo que necesito",
  "I know what I need",
] as const;

export function isSelfBuildLeadSubject(subject: string): boolean {
  return SELF_BUILD_LEAD_SUBJECT_PREFIXES.some((prefix) =>
    subject.startsWith(prefix),
  );
}

export type ParsedSelfBuildLeadItem = {
  sku: string;
  name: string;
  qty: number;
  unitPrice: number;
  subtotal: number;
  similarTo?: string;
  /** Capacidad cuando la línea es un disco por capacidad (sin SKU). */
  diskTb?: number;
};

export type ParsedSelfBuildLead = {
  items: ParsedSelfBuildLeadItem[];
  total: number | null;
  missingReference: string | null;
};

function parseMoney(raw: string): number {
  return Number(raw.replace(/,/g, ""));
}

const LEAD_ITEM_PATTERN =
  /^- (.+?) · (.+?) × (\d+) · \$([\d,]+\.\d{2}) (?:c\/u|each) · Subtotal \$([\d,]+\.\d{2})(.*)$/;
const LEAD_DISK_ES_PATTERN =
  /^- Disco duro para videovigilancia de (\d+) TB × (\d+) · \$([\d,]+\.\d{2}) (?:c\/u|each) · Subtotal \$([\d,]+\.\d{2})/;
const LEAD_DISK_EN_PATTERN =
  /^- (\d+) TB surveillance hard drive × (\d+) · \$([\d,]+\.\d{2}) (?:c\/u|each) · Subtotal \$([\d,]+\.\d{2})/;
const LEAD_SIMILAR_ES = /VERSIÓN SIMILAR ofrecida: el cliente pidió la referencia (.+?), que no está disponible/;
const LEAD_SIMILAR_EN = /SIMILAR VERSION offered: the customer asked for reference (.+?), which is not available/;
const LEAD_TOTAL_PATTERN = /^(?:Total de equipos|Equipment total): \$([\d,]+\.\d{2})$/m;
const LEAD_MISSING_ES = /Referencia que el cliente buscó y NO está en el catálogo: (.+?)\. Pide que se la coticen\./;
const LEAD_MISSING_EN = /Reference the customer looked for and is NOT in the catalog: (.+?)\. They ask us to quote it\./;

/**
 * Reconstruye la lista y el total desde el cuerpo de un lead
 * guardado por ESTA vía (formatos ES y EN de composeSelfBuildLead).
 * Es la fuente del historial del cliente: lo que se le muestra es
 * exactamente lo que quedó guardado en el panel de Jose.
 */
export function parseSelfBuildLeadMessage(
  message: string,
): ParsedSelfBuildLead {
  const items: ParsedSelfBuildLeadItem[] = [];
  for (const line of message.split("\n")) {
    const trimmed = line.trim();
    const diskMatch =
      LEAD_DISK_ES_PATTERN.exec(trimmed) ?? LEAD_DISK_EN_PATTERN.exec(trimmed);
    if (diskMatch) {
      const tb = Number(diskMatch[1]);
      items.push({
        sku: "",
        name: diskLineName(
          tb,
          LEAD_DISK_ES_PATTERN.test(trimmed) ? "es" : "en",
        ),
        qty: Number(diskMatch[2]),
        unitPrice: parseMoney(diskMatch[3]),
        subtotal: parseMoney(diskMatch[4]),
        diskTb: tb,
      });
      continue;
    }
    const match = LEAD_ITEM_PATTERN.exec(trimmed);
    if (!match) continue;
    const [, sku, name, qtyRaw, unitRaw, subtotalRaw, tail] = match;
    const similar =
      LEAD_SIMILAR_ES.exec(tail ?? "") ?? LEAD_SIMILAR_EN.exec(tail ?? "");
    items.push({
      sku,
      name,
      qty: Number(qtyRaw),
      unitPrice: parseMoney(unitRaw),
      subtotal: parseMoney(subtotalRaw),
      ...(similar ? { similarTo: similar[1] } : {}),
    });
  }
  const totalMatch = LEAD_TOTAL_PATTERN.exec(message);
  const missing =
    LEAD_MISSING_ES.exec(message) ?? LEAD_MISSING_EN.exec(message);
  return {
    items,
    total: totalMatch ? parseMoney(totalMatch[1]) : null,
    missingReference: missing ? missing[1] : null,
  };
}
