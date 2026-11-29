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
/* El listener marca un flag sincrónico al evento; el primer efecto de  */
/* layout que corre tras el cambio de ruta lo consume una sola vez.    */
/* ------------------------------------------------------------------ */

let popNavigationPending = false;
let popTrackingInitialized = false;

export function initPopNavigationTracking(): void {
  if (popTrackingInitialized || typeof window === "undefined") return;
  popTrackingInitialized = true;
  window.addEventListener("popstate", () => {
    popNavigationPending = true;
  });
}

export function consumePopNavigation(): boolean {
  const wasPending = popNavigationPending;
  popNavigationPending = false;
  return wasPending;
}
