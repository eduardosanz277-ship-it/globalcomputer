/**
 * Integración de los pasos de «Arma tu sistema» con el historial del
 * navegador (corrección pedida por Jose en vivo, 2026-12-16 19:39:
 * «cuando doy atrás no me lleva un paso atrás, me lleva completo»).
 *
 * El asistente vive entero en una sola página: sus 6 pasos nunca
 * cambiaban la URL, así que el atrás del navegador y el «Volver» del
 * sitio (que navega por el historial) no tenían ningún paso interno
 * al que volver: UNA pulsación sacaba del asistente a /services,
 * aunque el cliente fuera por el paso 4. El «Atrás» propio del
 * asistente sí bajaba paso a paso, pero quedaba al fondo del
 * formulario y Jose ni lo veía.
 *
 * Mecanismo: cada paso del asistente es una entrada del historial
 * con la MISMA URL y un marcador `gcWizardStep` en su estado. Las
 * entradas se crean con `history.pushState` SIN pasar URL a
 * propósito: el `pushState` parcheado por Next.js copia su estado
 * interno (`__NA` y el árbol) a la entrada nueva y, sin URL, no
 * dispara ninguna navegación del router: la ruta no cambia, solo
 * crece la pila. Al pulsar atrás (navegador o «Volver», que llama a
 * `router.back()` cuando hay historial interno), el navegador baja
 * a la entrada del paso anterior, dispara `popstate` con el estado
 * de destino y el asistente adopta ese paso. En el paso 1 la
 * entrada actual ya es la de llegada a la página: el siguiente
 * atrás sale del asistente como siempre.
 *
 * Detalle de Next.js que sostiene el diseño: los commits de estado
 * del router tras la carga inicial y tras cada travesía (pop)
 * conservan el estado personalizado de la entrada
 * (`preserveCustomHistoryState`), pero un commit tras una
 * navegación por enlace puede reescribir la entrada vigente sin
 * conservar claves ajenas y borrar el marcador de ESA entrada. Por
 * eso el asistente no depende solo del marcador: un `popstate` cuyo
 * destino no trae marcador pero SIGUE en la ruta del asistente solo
 * puede ser su entrada base, y se interpreta como el paso 1.
 *
 * Este módulo es deliberadamente fino y sin React: el componente
 * pone los efectos y aquí vive el protocolo (marcador, decisión
 * ante un `popstate` y el manejador de paso atrás que el botón
 * global «Volver» consulta), para poder probarlo con el historial
 * real de un DOM (jsdom) en
 * `scripts/test-build-system-wizard-history.ts`.
 */

/** Clave del marcador de paso dentro de `history.state`. */
export const WIZARD_STEP_STATE_KEY = "gcWizardStep";

/** Paso marcado en un estado del historial, o `null` si la entrada no es de un paso del asistente. */
export function readWizardStepMarker(state: unknown): number | null {
  if (typeof state !== "object" || state === null) return null;
  const raw = (state as Record<string, unknown>)[WIZARD_STEP_STATE_KEY];
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const step = Math.floor(raw);
  return step >= 0 ? step : null;
}

/**
 * Estado nuevo = el estado actual (con las claves internas de
 * Next.js intactas) más el marcador del paso. Nunca se construye un
 * estado desde cero: una entrada sin `__NA` haría que Next recargara
 * la página al aterrizar en ella con atrás/adelante.
 */
export function withWizardStepMarker(
  state: unknown,
  step: number,
): Record<string, unknown> {
  const base =
    typeof state === "object" && state !== null
      ? (state as Record<string, unknown>)
      : {};
  return { ...base, [WIZARD_STEP_STATE_KEY]: step };
}

/**
 * Prepara el historial al montar el asistente y devuelve el paso
 * que debe mostrarse:
 * - Si la entrada actual ya trae marcador (se volvió a la página
 *   con atrás/adelante, o el asistente se remontó sobre una de sus
 *   entradas), ese marcador manda: es la posición real del cliente
 *   en la pila, y las respuestas salen del borrador guardado.
 * - Si no trae (llegada nueva a la página), la entrada de llegada
 *   queda marcada como paso 1 y, si el borrador restaurado iba por
 *   un paso más avanzado, se reconstruyen las entradas intermedias
 *   para que cada atrás baje exactamente un paso también en esa
 *   visita restaurada.
 */
export function initWizardStepHistory(restoredStep: number): number {
  if (typeof window === "undefined") return restoredStep;
  try {
    const marker = readWizardStepMarker(window.history.state);
    if (marker !== null) return marker;
    const target = Math.max(0, Math.floor(restoredStep));
    window.history.replaceState(
      withWizardStepMarker(window.history.state, 0),
      "",
    );
    for (let s = 1; s <= target; s += 1) {
      window.history.pushState(
        withWizardStepMarker(window.history.state, s),
        "",
      );
    }
    return target;
  } catch {
    /* Historial no disponible: el asistente sigue solo en memoria. */
    return restoredStep;
  }
}

/** Apila la entrada del paso `step` (misma URL, sin navegar: no se pasa URL a propósito). */
export function pushWizardStepEntry(step: number): void {
  if (typeof window === "undefined") return;
  try {
    window.history.pushState(
      withWizardStepMarker(window.history.state, step),
      "",
    );
  } catch {
    /* Sin historial disponible: el paso cambia igual en memoria. */
  }
}

/** Reescribe el marcador de la entrada actual (resincronización defensiva). */
export function replaceWizardStepEntry(step: number): void {
  if (typeof window === "undefined") return;
  try {
    window.history.replaceState(
      withWizardStepMarker(window.history.state, step),
      "",
    );
  } catch {
    /* Sin historial disponible: nada que resincronizar. */
  }
}

export type WizardPopDecision =
  | { action: "ignore" }
  | { action: "adopt"; step: number }
  /** Tras enviar el lead: saltar de una vez a la entrada base para que el historial no deje pasos fantasma. */
  | { action: "collapse"; goDelta: number };

/**
 * Qué hace el asistente ante un `popstate`, según el marcador de la
 * entrada de destino y si el lead ya se envió:
 * - Sin marcador: el destino no es un paso del asistente (otra
 *   página, o su entrada base si un commit de Next le borró el
 *   marcador); lo resuelve el componente comparando la ruta.
 * - Con marcador y flujo vivo: adoptar ese paso.
 * - Con marcador y lead ya enviado: el cliente ya terminó; las
 *   entradas de paso que queden por debajo no deben atraparlo
 *   pulsando atrás entre pantallas de éxito, así que se salta
 *   directo a la entrada base (marcador 0) y el siguiente atrás ya
 *   sale de la página como antes de esta corrección.
 */
export function decideWizardPop(
  marker: number | null,
  sent: boolean,
): WizardPopDecision {
  if (marker === null) return { action: "ignore" };
  if (!sent) return { action: "adopt", step: marker };
  if (marker > 0) return { action: "collapse", goDelta: -marker };
  return { action: "ignore" };
}

/* ------------------------------------------------------------------ */
/* Manejador de paso atrás que el asistente registra mientras está   */
/* montado más allá de su primer paso, para que el botón global      */
/* «Volver» lo consulte antes de navegar.                            */
/*                                                                   */
/* El «Volver» global ya retrocede por el historial cuando el rastro */
/* interno tiene un paso anterior, y con las entradas por paso eso   */
/* basta en la navegación normal. Pero si el cliente aterrizó        */
/* directo en la página del asistente (enlace compartido, sin rastro  */
/* interno), el botón caía a su respaldo y empujaba la ruta padre     */
/* (/services) ENCIMA de la pila, sacando al cliente a mitad del     */
/* flujo. Con el manejador registrado, el botón delega primero en el */
/* asistente (que baja un paso por el historial) y solo sigue su     */
/* lógica de siempre cuando no hay asistente montado o ya está en    */
/* su primer paso: en el resto del sitio este registro nunca existe  */
/* y el botón se comporta exactamente igual que antes.               */
/* ------------------------------------------------------------------ */

let wizardStepBackHandler: (() => void) | null = null;

/** Registra el paso atrás del asistente; devuelve la función para desregistrarlo (limpieza del efecto). */
export function registerWizardStepBack(handler: () => void): () => void {
  wizardStepBackHandler = handler;
  return () => {
    if (wizardStepBackHandler === handler) {
      wizardStepBackHandler = null;
    }
  };
}

/**
 * Si hay un asistente montado más allá de su primer paso, ejecuta su
 * paso atrás y devuelve `true` (el toque ya se consumió). Si no hay
 * ninguno, devuelve `false` y el llamante sigue su navegación normal.
 */
export function consumeWizardStepBack(): boolean {
  if (!wizardStepBackHandler) return false;
  wizardStepBackHandler();
  return true;
}
