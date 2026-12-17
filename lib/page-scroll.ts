/**
 * Memoria de posición de scroll por página (sessionStorage, por pestaña)
 * para las llegadas con los botones «Volver» del propio sitio.
 *
 * Reporte de Jose (2026-12-16 19:39, en video): estando ARRIBA en la
 * página de un servicio (Alarmas), tocó «Volver» y aterrizó en el índice
 * de servicios pero AL FONDO de la página (se veía el pie con los medios
 * de pago); tuvo que subir él mismo hasta la lista de servicios.
 *
 * Causa: todos los «Volver» del sitio navegan igual (ver
 * `StorefrontGlobalBackLink`): con historial interno hacen
 * `router.back()` —una travesía «pop»— y SIN historial hacen `push` a la
 * ruta de respaldo forzando el inicio. En la rama «pop» la posición de
 * aterrizaje quedaba enteramente en manos de la restauración nativa del
 * navegador/Next, y este sitio no tenía memoria propia de posiciones
 * fuera de los listados de productos (`lib/listing-scroll`). La
 * restauración nativa no es fiable aquí: la página destino se remonta
 * (los dos árboles (pub)/(main) comparten la sesión pero no el layout) y
 * su contenido crece tras el primer pintado (streaming, imágenes), así
 * que la posición nativa se pierde o se sustituye por el desplazamiento
 * de otra visita o de la página anterior — el fondo heredado del video.
 *
 * Aquí se guarda, por URL exacta (ruta + query, como el rastro de
 * `lib/history-trail`), la última posición `scrollY` de cada página de
 * la sesión. Al aterrizar en una página por un «Volver» del sitio (la
 * llegada durable `gc:last-back-arrival` que el propio botón registra en
 * el clic, antes de navegar), `ScrollToTopOnPathname` restaura ESA
 * posición; si la página no tiene posición registrada, la llegada es
 * ARRIBA del todo. Nunca se hereda el desplazamiento de otra página.
 *
 * Alcance: SOLO las llegadas por «Volver» del sitio. Las navegaciones
 * nuevas y los pasos atrás/adelante del navegador conservan su
 * comportamiento actual, y los listados de productos quedan fuera: su
 * restauración (posición + producto ancla) ya vive en
 * `lib/listing-scroll` y no debe pelearse con esta.
 */

const PAGE_SCROLL_KEY = "gc:page-scroll:v1";
const MAX_ENTRIES = 40;

/**
 * Marca de la última llegada «Volver» ya atendida por esta memoria
 * (la `at` de la llegada). La llegada durable la comparten otros
 * consumidores (el header y su menú «Categorías», el catálogo), así que
 * no se borra ni se consume: cada llegada se aplica una sola vez
 * recordando cuál fue la última aplicada, y el recuerdo vive en
 * sessionStorage para sobrevivir al cruce de árboles (pub)/(main),
 * igual que el resto del estado de la navegación.
 */
const APPLIED_ARRIVAL_KEY = "gc:page-scroll:applied-arrival";

/**
 * Ventana de frescura de una llegada «Volver»: el clic y el aterrizaje
 * van pegados (incluso con remontaje entre árboles), así que una llegada
 * más vieja que esto no es la navegación que está ocurriendo.
 */
const BAND_ARRIVAL_FRESH_MS = 60_000;

export type PageScrollEntry = {
  /** Posición vertical del documento la última vez que se vio la página. */
  y: number;
  /** Última vez que se guardó la posición (ms). */
  at: number;
};

type PageScrollMap = Record<string, PageScrollEntry>;

function readMap(): PageScrollMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(PAGE_SCROLL_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return {};
    const map: PageScrollMap = {};
    for (const [href, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      const entry = value as Partial<PageScrollEntry> | null;
      if (
        entry &&
        typeof entry.y === "number" &&
        Number.isFinite(entry.y) &&
        typeof entry.at === "number"
      ) {
        map[href] = { y: Math.max(0, entry.y), at: entry.at };
      }
    }
    return map;
  } catch {
    return {};
  }
}

function writeMap(map: PageScrollMap): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(map).sort((a, b) => b[1].at - a[1].at);
    const trimmed = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
    window.sessionStorage.setItem(PAGE_SCROLL_KEY, JSON.stringify(trimmed));
  } catch {
    /* storage lleno o bloqueado */
  }
}

/**
 * Última marca de guardado de la sesión: las marcas se fuerzan
 * estrictamente crecientes para que el recorte por recencia refleje el
 * orden real de escritura aunque varios guardados caigan dentro del
 * mismo milisegundo (con marcas empatadas, el orden se perdía al
 * releer el mapa y el recorte expulsaba las páginas recién visitadas).
 */
let lastSaveAt = 0;

/** Guarda la posición actual de la página `href` (ruta + query). */
export function savePageScroll(href: string, y: number): void {
  if (typeof window === "undefined" || !href) return;
  if (!Number.isFinite(y)) return;
  const map = readMap();
  const now = Date.now();
  const at = now > lastSaveAt ? now : lastSaveAt + 1;
  lastSaveAt = at;
  map[href] = { y: Math.max(0, Math.round(y)), at };
  writeMap(map);
}

/** Posición guardada de `href`, o `null` si esta sesión no la registró. */
export function readPageScroll(href: string): PageScrollEntry | null {
  if (typeof window === "undefined" || !href) return null;
  return readMap()[href] ?? null;
}

function readAppliedArrivalAt(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(APPLIED_ARRIVAL_KEY);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** Marca la llegada `arrivalAt` como ya aplicada por esta memoria. */
export function markBandArrivalScrollApplied(arrivalAt: number): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(APPLIED_ARRIVAL_KEY, String(arrivalAt));
  } catch {
    /* storage lleno o bloqueado */
  }
}

export type BandArrivalScrollPlan =
  | { kind: "restore"; y: number; arrivalAt: number }
  | { kind: "top"; arrivalAt: number };

/**
 * Plan de scroll para el aterrizaje actual si viene de un «Volver» del
 * sitio, o `null` si esta llegada no es de la banda (o ya se aplicó):
 * - `restore`: la página destino tiene posición registrada de ESTA
 *   sesión y la llegada es posterior a ese registro: se vuelve donde el
 *   usuario dejó esa página.
 * - `top`: la llegada es de la banda pero no hay posición válida de la
 *   página (nunca se vio, se dejó arriba, o su registro es posterior a
 *   la llegada y por tanto no es «donde la dejó» sino de esta misma
 *   visita): la página abre arriba del todo, jamás con un desplazamiento
 *   heredado.
 *
 * La guarda «la llegada debe ser posterior al registro» es la misma del
 * catálogo (`lib/listing-scroll`): una llegada vieja no puede apuntar a
 * una posición guardada después de ella.
 */
export function planBandArrivalScroll(
  href: string,
  arrival: { href: string; at: number } | null,
  now: number = Date.now(),
): BandArrivalScrollPlan | null {
  if (typeof window === "undefined" || !href) return null;
  if (!arrival || arrival.href !== href) return null;
  if (now - arrival.at > BAND_ARRIVAL_FRESH_MS) return null;
  if (readAppliedArrivalAt() === arrival.at) return null;
  const entry = readPageScroll(href);
  if (entry && entry.y > 0 && arrival.at >= entry.at - 2_000) {
    return { kind: "restore", y: entry.y, arrivalAt: arrival.at };
  }
  return { kind: "top", arrivalAt: arrival.at };
}
