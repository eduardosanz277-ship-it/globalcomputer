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
 */

export type UtmAttribution = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
};

const UTM_STORAGE_KEY = "gc_utm";
const UTM_PARAMS = ["utm_source", "utm_medium", "utm_campaign"] as const;
const MAX_UTM_LENGTH = 200;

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
  } catch {
    // sessionStorage puede fallar (modo privado); la atribución es
    // opcional y nunca debe romper la navegación.
  }
}

/** Lee la atribución UTM guardada en la sesión, si existe. */
export function readUtmAttribution(): UtmAttribution | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(UTM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const utm: UtmAttribution = {};
    for (const key of UTM_PARAMS) {
      const value =
        typeof parsed[key] === "string"
          ? cleanUtmValue(parsed[key] as string)
          : undefined;
      if (value) utm[key] = value;
    }
    return Object.keys(utm).length > 0 ? utm : null;
  } catch {
    return null;
  }
}
