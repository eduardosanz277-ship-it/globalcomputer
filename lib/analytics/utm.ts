/**
 * Captura de atribución UTM de la visita (p. ej. la campaña de ChatGPT
 * Ads, que aterriza en /services?utm_source=chatgpt&utm_medium=cpc&
 * utm_campaign=servicios-florida-chatgpt).
 *
 * Al aterrizar con parámetros UTM en la URL se guardan en sessionStorage
 * (viven lo que dura la pestaña, suficientes para navegar del aterrizaje
 * al formulario) y el formulario de servicios/estimados los adjunta a su
 * envío para que el puente al CRM (GoHighLevel) los reciba. Sin UTM en la
 * URL no se toca el almacenamiento: se conserva la última atribución de
 * la sesión.
 *
 * Además se espejan en localStorage con fecha (vigencia 30 días): el
 * cliente que aterriza desde una campaña, cierra la pestaña y vuelve
 * otro día a enviar el formulario conserva la atribución de su primera
 * visita. La lectura prefiere la sesión actual (la visita en curso
 * manda) y solo cae al espejo durable si la sesión no trae atribución.
 */

export type UtmAttribution = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
};

const UTM_STORAGE_KEY = "gc_utm";
const UTM_DURABLE_STORAGE_KEY = "gc_utm_durable";
/** El espejo durable conserva la atribución de la primera visita 30 días. */
const UTM_DURABLE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const UTM_PARAMS = ["utm_source", "utm_medium", "utm_campaign"] as const;
const MAX_UTM_LENGTH = 200;

function parseUtmRecord(parsed: unknown): UtmAttribution | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const utm: UtmAttribution = {};
  for (const key of UTM_PARAMS) {
    const value =
      typeof record[key] === "string"
        ? cleanUtmValue(record[key] as string)
        : undefined;
    if (value) utm[key] = value;
  }
  return Object.keys(utm).length > 0 ? utm : null;
}

/** Espejo durable de la atribución (localStorage, con fecha de captura). */
function writeDurableUtm(utm: UtmAttribution): void {
  try {
    window.localStorage.setItem(
      UTM_DURABLE_STORAGE_KEY,
      JSON.stringify({ ...utm, capturedAt: Date.now() }),
    );
  } catch {
    // localStorage puede fallar (modo privado); la atribución de la
    // sesión ya quedó guardada y es la que manda.
  }
}

function readDurableUtm(): UtmAttribution | null {
  try {
    const raw = window.localStorage.getItem(UTM_DURABLE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const capturedAt =
      typeof parsed.capturedAt === "number" ? parsed.capturedAt : 0;
    if (!capturedAt || Date.now() - capturedAt > UTM_DURABLE_TTL_MS) {
      window.localStorage.removeItem(UTM_DURABLE_STORAGE_KEY);
      return null;
    }
    return parseUtmRecord(parsed);
  } catch {
    return null;
  }
}

function cleanUtmValue(value: string | null): string | undefined {
  if (!value) return undefined;
  const clean = value.trim().slice(0, MAX_UTM_LENGTH);
  return clean ? clean : undefined;
}

/** Si la URL actual trae UTM, los guarda en sessionStorage. */
export function captureUtmAttributionFromUrl(): void {
  if (typeof window === "undefined") return;
  try {
    const params = new URLSearchParams(window.location.search);
    const utm: UtmAttribution = {};
    for (const key of UTM_PARAMS) {
      const value = cleanUtmValue(params.get(key));
      if (value) utm[key] = value;
    }
    if (Object.keys(utm).length === 0) return;
    window.sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(utm));
    writeDurableUtm(utm);
  } catch {
    // sessionStorage puede fallar (modo privado); la atribución es
    // opcional y nunca debe romper la navegación.
  }
}

/**
 * Lee la atribución UTM vigente: primero la de la sesión en curso y,
 * si la pestaña es nueva, el espejo durable de la primera visita
 * (hasta 30 días), para que un regreso posterior conserve la campaña
 * que trajo al cliente.
 */
export function readUtmAttribution(): UtmAttribution | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(UTM_STORAGE_KEY);
    if (raw) {
      const sessionUtm = parseUtmRecord(JSON.parse(raw) as unknown);
      if (sessionUtm) return sessionUtm;
    }
  } catch {
    // Sin sesión legible se intenta el espejo durable.
  }
  return readDurableUtm();
}
