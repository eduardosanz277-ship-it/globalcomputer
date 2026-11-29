/**
 * Rastro de navegación de la pestaña (sessionStorage) + detección de
 * navegaciones «pop» (atrás/adelante del navegador).
 *
 * Next.js 16 no expone la posición en el historial (`history.state.idx`
 * desapareció; el estado solo trae claves internas), y `document.referrer`
 * no cambia en navegaciones SPA. Sin una señal propia no se puede saber si
 * `router.back()` volvería a una página del sitio o saldría de él, ni
 * distinguir un «atrás» de una navegación nueva para restaurar el scroll.
 *
 * El rastro se sincroniza en cada cambio de ruta desde
 * `ScrollToTopOnPathname` (layout raíz): conserva la pila de URLs de la
 * sesión y el índice actual, siguiendo pushes, reemplazos (`replace`, p. ej.
 * la paginación del catálogo) y pops.
 */

const HISTORY_TRAIL_KEY = "gc:history-trail";
const TRAIL_MAX_ENTRIES = 50;

export type HistoryTrail = {
  stack: string[];
  index: number;
};

export function currentHistoryHref(): string {
  if (typeof window === "undefined") return "";
  return `${window.location.pathname}${window.location.search}`;
}

function readHistoryTrail(): HistoryTrail {
  if (typeof window === "undefined") return { stack: [], index: -1 };
  try {
    const raw = window.sessionStorage.getItem(HISTORY_TRAIL_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (
      parsed &&
      Array.isArray(parsed.stack) &&
      typeof parsed.index === "number"
    ) {
      return {
        stack: parsed.stack.filter(
          (item: unknown): item is string => typeof item === "string",
        ),
        index: parsed.index,
      };
    }
  } catch {
    /* storage lleno o bloqueado */
  }
  return { stack: [], index: -1 };
}

function writeHistoryTrail(trail: HistoryTrail): void {
  if (typeof window === "undefined") return;
  try {
    const overflow = Math.max(0, trail.stack.length - TRAIL_MAX_ENTRIES);
    const stack = overflow > 0 ? trail.stack.slice(overflow) : trail.stack;
    const index = Math.max(0, trail.index - overflow);
    window.sessionStorage.setItem(
      HISTORY_TRAIL_KEY,
      JSON.stringify({ stack, index }),
    );
  } catch {
    /* storage lleno o bloqueado */
  }
}

export type HistorySyncKind = "init" | "push" | "pop";

/**
 * Actualiza el rastro con la URL actual.
 * - `init`: primer render tras una carga completa; conserva la pila si la
 *   URL coincide con la posición guardada (recarga) y la reinicia si la
 *   pestaña llegó a otra página por fuera de la SPA.
 * - `push`: navegación nueva; descarta el «adelante» y apila.
 * - `pop`: atrás/adelante; mueve el índice a la entrada coincidente.
 */
export function syncHistoryTrail(href: string, kind: HistorySyncKind): void {
  if (typeof window === "undefined" || !href) return;
  const trail = readHistoryTrail();

  if (trail.stack.length === 0 || trail.index < 0) {
    writeHistoryTrail({ stack: [href], index: 0 });
    return;
  }

  if (kind === "push") {
    if (trail.stack[trail.index] === href) return;
    trail.stack = trail.stack.slice(0, trail.index + 1);
    trail.stack.push(href);
    trail.index += 1;
    writeHistoryTrail(trail);
    return;
  }

  /** `init` y `pop` comparten la búsqueda de la URL en la pila. */
  if (trail.stack[trail.index] === href) {
    if (kind === "init") writeHistoryTrail(trail);
    return;
  }
  if (trail.stack[trail.index - 1] === href) {
    trail.index -= 1;
    writeHistoryTrail(trail);
    return;
  }
  if (trail.stack[trail.index + 1] === href) {
    trail.index += 1;
    writeHistoryTrail(trail);
    return;
  }
  if (kind === "init") {
    /** Carga completa en una URL que la pila no conoce: sesión nueva de hecho. */
    writeHistoryTrail({ stack: [href], index: 0 });
  }
  /** En `pop` sin coincidencia se conserva la pila: el índice se corrige
   *  en la siguiente sincronización con coincidencia. */
}

/** ¿Hay una entrada anterior del propio sitio en el historial? */
export function historyTrailCanGoBack(): boolean {
  const trail = readHistoryTrail();
  return trail.index > 0 && trail.stack.length > 1;
}

/** URL de la entrada anterior según el rastro (o `null` si no hay). */
export function historyTrailBackHref(): string | null {
  const trail = readHistoryTrail();
  if (trail.index <= 0) return null;
  return trail.stack[trail.index - 1] ?? null;
}

/* ------------------------------------------------------------------ */
/* Detección de navegaciones «pop» (atrás/adelante del navegador).     */
/* El listener guarda el DESTINO EXACTO de la travesía (ruta + query   */
/* en el momento del evento, cuando la URL ya cambió); el primer       */
/* efecto de layout que corre tras el cambio de ruta lo consume una    */
/* sola vez y solo lo honra si la URL actual es ese mismo destino.     */
/*                                                                     */
/* Un flag suelto sin destino se filtraba a la siguiente navegación    */
/* nueva: las travesías que no cambian la ruta (atrás/adelante entre   */
/* estados del mismo listado, que solo difieren en la query, o entre   */
/* secciones del home, que solo difieren en el hash) marcan el flag y  */
/* el efecto no corre hasta el próximo cambio de ruta, de modo que un  */
/* toque fresco en un producto se clasificaba como «pop», no se        */
/* forzaba el inicio y la ficha abría con el scroll de la página       */
/* anterior (a menudo, el final). Atar la señal al destino lo evita    */
/* sin tocar la restauración real de atrás/adelante.                   */
/* ------------------------------------------------------------------ */

let pendingPopHref: string | null = null;
let popTrackingInitialized = false;

export function initPopNavigationTracking(): void {
  if (popTrackingInitialized || typeof window === "undefined") return;
  popTrackingInitialized = true;
  window.addEventListener("popstate", () => {
    pendingPopHref = currentHistoryHref();
  });
}

/**
 * Consume la señal de «pop» pendiente y dice si la travesía aterrizó
 * exactamente en `href` (la URL actual al correr el efecto). Consume
 * siempre: una señal cuyo destino no coincide con la URL actual es
 * vieja (quedó de una travesía sin cambio de ruta) y se descarta, para
 * que nunca contamine una navegación nueva posterior.
 */
export function consumePopNavigation(href: string): boolean {
  const pending = pendingPopHref;
  pendingPopHref = null;
  return pending != null && pending === href;
}
