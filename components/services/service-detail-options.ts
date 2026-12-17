/**
 * Opciones y composición de los campos de DETALLE por servicio del
 * formulario de estimado y del cotizador «Arma tu sistema»
 * (ampliación pedida por Jose el 2026-12-16: sacarle más información
 * al cliente con casillas genéricas, sin pedir modelos ni calidades
 * exactas).
 *
 * Diseño (criterios de Jose, 2026-12-16):
 * - Las cantidades se capturan IDÉNTICAS en ambos canales con un
 *   CONTADOR táctil grande (− / número / +) de 0 a 99 (rediseño de
 *   las 19:22: fuera las «bolitas» de números 0 a 16 y fuera la
 *   opción aparte «Más de 16»; el cliente sigue tocando + y el
 *   número EXACTO que eligió es el que llega en el lead).
 * - En cámaras la cantidad se captura como exterior + interior y el
 *   total se DERIVA de la suma exacta, no se pide dos veces.
 * - Todo es opcional: lo que el cliente deje sin tocar o en «No sé»
 *   se omite del mensaje del lead; si un bloque entero queda vacío,
 *   no va línea de detalle.
 */

export type DetailLang = "es" | "en";

/** Tope del contador de cantidades: de 0 a 99, sin opción «más de». */
export const COUNT_MAX = 99;

/**
 * Valor heredado «Más de 16» de la fila de números anterior. El
 * contador ya no lo produce; se conserva solo para etiquetar con
 * sentido un valor viejo si apareciera en un estado previo.
 */
export const MORE_THAN_16 = "17+";

/** Valor «No sé la cantidad» de los selectores de alarma y acceso. */
export const NOT_SURE_COUNT = "ns";

/** Etiqueta de un valor de cantidad: el número exacto o «Más de 16». */
export function countValueLabel(value: string, lang: DetailLang): string {
  if (value === MORE_THAN_16) {
    return lang === "es" ? "Más de 16" : "More than 16";
  }
  return value;
}

export const MEGAPIXEL_VALUES = ["2", "4", "5", "8"] as const;
export const MEGAPIXEL_NOT_SURE = "ns";

/**
 * Etiqueta de un valor de resolución. «8» y el valor heredado «4K» son
 * lo mismo (4K ≈ 8 MP): se muestran unificados como «8 MP (4K)»
 * (observación de Jose, 2026-12-16 19:21: un cliente no debe elegir
 * entre dos nombres del mismo valor).
 */
export function megapixelLabel(value: string): string {
  if (value === "8" || value === "4K") return "8 MP (4K)";
  return `${value} MP`;
}
/** Audio de cámaras como lo decide el cliente (refinamiento de Jose, 2026-12-16 18:47): solo escuchar, dos vías, sin audio o que lo asesoren. */
export const AUDIO_VALUES = ["escuchar", "dosvias", "no", "ns"] as const;

export type CameraDetail = {
  exterior: string;
  interior: string;
  /** "2" | "4" | "5" | "8" | "ns" (preseleccionado «No sé»). El valor heredado "4K" se lee como "8". */
  megapixels: string;
  /** "escuchar" | "dosvias" | "no" | "ns" | "" (sin elegir). */
  audio: string;
};

export type AlarmDetail = {
  contacts: string;
  motion: string;
  smoke: string;
  flood: string;
  glass: string;
  keypad: string;
  sirenIndoor: string;
  sirenOutdoor: string;
};

export type AccessDetail = {
  doors: string;
};

/**
 * Detalle de SISTEMAS DE AUDIO (servicio nuevo pedido por Jose el
 * 2026-12-16 19:49: «sistemas de audio para casas y negocios» que
 * faltaba en la oferta, en los estimados y en «Arma tu sistema»).
 * Sin marcas ni modelos: cuántas bocinas, en qué áreas, para qué
 * uso y si quiere controlarlo desde el teléfono.
 */
export type AudioSystemDetail = {
  speakers: string;
  /** "interior" | "exterior" | "ambas" | "" (sin elegir). */
  areas: string;
  /** "musica" | "voceo" | "ambos" | "" (sin elegir). */
  purpose: string;
  /** "si" | "no" | "ns" | "" (sin elegir). */
  phoneControl: string;
};

export const AUDIO_AREA_VALUES = ["interior", "exterior", "ambas"] as const;
export const AUDIO_PURPOSE_VALUES = ["musica", "voceo", "ambos"] as const;
export const AUDIO_PHONE_VALUES = ["si", "no", "ns"] as const;

export const EMPTY_CAMERA_DETAIL: CameraDetail = {
  exterior: "",
  interior: "",
  megapixels: MEGAPIXEL_NOT_SURE,
  audio: "",
};
export const EMPTY_ALARM_DETAIL: AlarmDetail = {
  contacts: "",
  motion: "",
  smoke: "",
  flood: "",
  glass: "",
  keypad: "",
  sirenIndoor: "",
  sirenOutdoor: "",
};
export const EMPTY_ACCESS_DETAIL: AccessDetail = { doors: "" };
export const EMPTY_AUDIO_DETAIL: AudioSystemDetail = {
  speakers: "",
  areas: "",
  purpose: "",
  phoneControl: "",
};

function isFilledCount(value: string): boolean {
  return value !== "" && value !== NOT_SURE_COUNT;
}

/** Total exacto de dos cantidades (exterior + interior); si alguna es «Más de 16», el total también. */
function derivedTotalLabel(a: string, b: string, lang: DetailLang): string {
  if (a === MORE_THAN_16 || b === MORE_THAN_16) {
    return countValueLabel(MORE_THAN_16, lang);
  }
  return String(Number(a) + Number(b));
}

/**
 * Línea de detalle de cámaras para el lead (y el resumen del asistente).
 * Devuelve null si el cliente no aportó ningún dato aprovechable.
 * Ej.: «Cámaras: 6 en total (4 exterior · 2 interior) · 8 MP (4K) · Hablar y escuchar».
 */
export function composeCameraDetailLine(
  detail: CameraDetail,
  lang: DetailLang,
): string | null {
  const parts: string[] = [];
  const ext = isFilledCount(detail.exterior) ? detail.exterior : "";
  const int = isFilledCount(detail.interior) ? detail.interior : "";
  if (ext && int) {
    const total = derivedTotalLabel(ext, int, lang);
    parts.push(
      lang === "es"
        ? `${total} en total (${countValueLabel(ext, lang)} exterior · ${countValueLabel(int, lang)} interior)`
        : `${total} total (${countValueLabel(ext, lang)} outdoor · ${countValueLabel(int, lang)} indoor)`,
    );
  } else if (ext) {
    parts.push(
      lang === "es"
        ? `${countValueLabel(ext, lang)} en exterior`
        : `${countValueLabel(ext, lang)} outdoor`,
    );
  } else if (int) {
    parts.push(
      lang === "es"
        ? `${countValueLabel(int, lang)} en interior`
        : `${countValueLabel(int, lang)} indoor`,
    );
  }
  if (detail.megapixels && detail.megapixels !== MEGAPIXEL_NOT_SURE) {
    parts.push(megapixelLabel(detail.megapixels));
  }
  if (detail.audio === "escuchar") {
    parts.push(lang === "es" ? "Solo escuchar" : "Listen only");
  } else if (detail.audio === "dosvias") {
    parts.push(
      lang === "es" ? "Hablar y escuchar" : "Talk and listen (two-way)",
    );
  } else if (detail.audio === "no") {
    parts.push(lang === "es" ? "Sin audio" : "No audio");
  }
  if (parts.length === 0) return null;
  return `${lang === "es" ? "Cámaras" : "Cameras"}: ${parts.join(" · ")}`;
}

/**
 * Línea de detalle de la alarma. Sin modelo ni calidad exacta: los
 * componentes principales de un sistema tipo Ajax en números exactos (ampliación
 * pedida por Jose el 2026-12-16 18:40, guiada por el catálogo de Ajax,
 * con su corrección de las 18:42: sin controles remotos, con teclado y
 * las sirenas separadas en interior y exterior; no todo el catálogo,
 * solo los principales).
 * Ej.: «Alarma: Contactos de puertas y ventanas: 5 · Sensores de movimiento: 2 · Sirena interior: 1».
 */
const ALARM_COMPONENT_LABELS: {
  field: keyof AlarmDetail;
  es: string;
  en: string;
}[] = [
  { field: "contacts", es: "Contactos de puertas y ventanas", en: "Door and window contacts" },
  { field: "motion", es: "Sensores de movimiento", en: "Motion sensors" },
  { field: "smoke", es: "Sensores de humo", en: "Smoke sensors" },
  { field: "flood", es: "Sensores de inundación / agua", en: "Water leak / flood sensors" },
  { field: "glass", es: "Sensores de rotura de cristal", en: "Glass break sensors" },
  { field: "keypad", es: "Teclado", en: "Keypad" },
  { field: "sirenIndoor", es: "Sirena interior", en: "Indoor siren" },
  { field: "sirenOutdoor", es: "Sirena exterior", en: "Outdoor siren" },
];

export function composeAlarmDetailLine(
  detail: AlarmDetail,
  lang: DetailLang,
): string | null {
  const parts: string[] = [];
  for (const { field, es, en } of ALARM_COMPONENT_LABELS) {
    const value = detail[field];
    if (isFilledCount(value)) {
      parts.push(`${lang === "es" ? es : en}: ${countValueLabel(value, lang)}`);
    }
  }
  if (parts.length === 0) return null;
  return `${lang === "es" ? "Alarma" : "Alarm"}: ${parts.join(" · ")}`;
}

/**
 * Línea de detalle de sistemas de audio para el lead (y el resumen
 * del asistente). Devuelve null si el cliente no aportó ningún dato.
 * Ej.: «Audio: 8 bocinas · Interior y exterior · Música ambiental · Control desde el teléfono: Sí».
 */
export function composeAudioDetailLine(
  detail: AudioSystemDetail,
  lang: DetailLang,
): string | null {
  const parts: string[] = [];
  if (isFilledCount(detail.speakers)) {
    parts.push(
      lang === "es"
        ? `${countValueLabel(detail.speakers, lang)} bocinas`
        : `${countValueLabel(detail.speakers, lang)} speakers`,
    );
  }
  if (detail.areas === "interior") {
    parts.push(lang === "es" ? "Interior" : "Indoor");
  } else if (detail.areas === "exterior") {
    parts.push(lang === "es" ? "Exterior" : "Outdoor");
  } else if (detail.areas === "ambas") {
    parts.push(lang === "es" ? "Interior y exterior" : "Indoor and outdoor");
  }
  if (detail.purpose === "musica") {
    parts.push(lang === "es" ? "Música ambiental" : "Background music");
  } else if (detail.purpose === "voceo") {
    parts.push(lang === "es" ? "Anuncios y voceo" : "Announcements and paging");
  } else if (detail.purpose === "ambos") {
    parts.push(
      lang === "es"
        ? "Música ambiental y anuncios"
        : "Background music and announcements",
    );
  }
  if (detail.phoneControl === "si") {
    parts.push(
      lang === "es"
        ? "Control desde el teléfono: Sí"
        : "Phone control: Yes",
    );
  } else if (detail.phoneControl === "no") {
    parts.push(
      lang === "es" ? "Control desde el teléfono: No" : "Phone control: No",
    );
  }
  if (parts.length === 0) return null;
  return `Audio: ${parts.join(" · ")}`;
}

/** Línea de detalle de control de acceso: «Control de acceso: Puertas: 4». */
export function composeAccessDetailLine(
  detail: AccessDetail,
  lang: DetailLang,
): string | null {
  if (!isFilledCount(detail.doors)) return null;
  return lang === "es"
    ? `Control de acceso: Puertas: ${countValueLabel(detail.doors, lang)}`
    : `Access control: Doors: ${countValueLabel(detail.doors, lang)}`;
}
