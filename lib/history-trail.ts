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
 *
 * La sincronización corre también en cambios de solo query (paginación,
 * filtros, búsqueda): antes el rastro solo veía cambios de ruta y su tope
 * quedaba desfasado de la URL real, así que al volver el índice no casaba
 * con el historial y el botón «Volver» caía al respaldo por ruta (un salto
 * al inicio o a la marca) habiendo un paso real. Push y `replace` se
 * distinguen por el delta de `history.length` (el push crece, el replace
 * no), que se guarda junto al rastro y sobrevive a las cargas completas.
 */

const HISTORY_TRAIL_KEY = "gc:history-trail";
const TRAIL_MAX_ENTRIES = 50;

export type HistoryTrail = {
  stack: string[];
  index: number;
  /** `history.length` de la pestaña en la última sincronización. */
  lastHistoryLength?: number;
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
        lastHistoryLength:
          typeof parsed.lastHistoryLength === "number"
            ? parsed.lastHistoryLength
            : undefined,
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
      JSON.stringify({
        stack,
        index,
        /**
         * Sin persistir este campo, la detección push/replace por delta de
         * `history.length` nunca funcionaba: cada lectura lo veía ausente y
         * todo `replace` (filtros del catálogo) se trataba como push,
         * dejando entradas fantasma en el rastro.
         */
        lastHistoryLength: trail.lastHistoryLength,
      }),
    );
  } catch {
    /* storage lleno o bloqueado */
  }
}

export type HistorySyncKind = "init" | "push" | "pop";

/**
 * ¿El documento actual ES una travesía atrás/adelante con recarga
 * completa? El tipo de navegación del propio documento (`back_forward`)
 * es la señal que sobrevive a la recarga: el `popstate` pudo dispararse
 * en el documento anterior (que persistió la llegada) o no llegar a
 * ningún listener si la travesía restauró el documento desde la caché
 * de atrás/adelante. Es la misma señal que el catálogo usa para su
 * clave de llegada `bf:` en `backArrivalKey`.
 */
function isBackForwardDocumentLoad(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const entry = window.performance?.getEntriesByType?.(
      "navigation",
    )?.[0] as PerformanceNavigationTiming | undefined;
    return entry?.type === "back_forward";
  } catch {
    return false;
  }
}

/**
 * Índice de la ocurrencia de `href` en la pila más cercana a `index`
 * (ante empate, la anterior: volver atrás es el caso común), o -1.
 */
function nearestStackIndex(stack: string[], href: string, index: number): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < stack.length; i += 1) {
    if (stack[i] !== href) continue;
    const distance = Math.abs(i - index);
    if (distance < bestDistance || (distance === bestDistance && i < best)) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Actualiza el rastro con la URL actual.
 * - `init`: primer render tras una carga completa. Conserva la pila si la
 *   URL coincide con la posición guardada (recarga); si la carga fue una
 *   navegación dura dentro del sitio, el delta de `history.length` dice si
 *   apiló (push) o sustituyó (replace) y la pila se ajusta sin perder los
 *   pasos anteriores.
 * - `push`: navegación nueva. Si `history.length` creció es un push real:
 *   descarta el «adelante» y apila. Si no creció, fue un `replace` (p. ej.
 *   los filtros del catálogo): sustituye la entrada actual, sin mover el
 *   índice ni inventar un paso que el historial no tiene.
 * - `pop`: atrás/adelante; mueve el índice a la ocurrencia más cercana del
 *   destino en la pila (la búsqueda ya no se limita a las entradas
 *   adyacentes: un índice desfasado por un paso no registrado se corrige
 *   aquí en vez de quedarse mal para el siguiente «Volver»).
 *
 * Si el destino de una travesía (en `pop`, o en `init` cuando el
 * documento es una recarga por travesía) NO está en la pila —el caso
 * sistemático es una entrada que `commitHistoryBackStep` desapiló al
 * confirmar un «Volver» del sitio y que el historial real conserva—,
 * la pantalla mostrada se inserta tras la posición actual y pasa a
 * ser el tope, en vez de sobrescribir la entrada vigente o dejar el
 * índice desfasado: su «Volver» apunta a la pantalla que se acaba de
 * dejar (segunda reapertura del 2026-12-17).
 */
export function syncHistoryTrail(href: string, kind: HistorySyncKind): void {
  if (typeof window === "undefined" || !href) return;
  const historyLength = window.history.length;
  const trail = readHistoryTrail();

  if (kind !== "pop") {
    /** Una navegación nueva supera al último pop registrado. */
    lastPopHref = null;
  }

  if (trail.stack.length === 0 || trail.index < 0) {
    writeHistoryTrail({ stack: [href], index: 0, lastHistoryLength: historyLength });
    return;
  }

  if (kind === "pop") {
    if (trail.stack[trail.index] !== href) {
      const found = nearestStackIndex(trail.stack, href, trail.index);
      if (found >= 0) {
        trail.index = found;
      } else {
        /**
         * Reparación (segunda reapertura del 2026-12-17): la travesía
         * aterrizó en una URL que el rastro NO tiene. La causa
         * sistemática es el propio `commitHistoryBackStep`: al
         * confirmar un «Volver» del sitio desapila el rastro hasta el
         * destino, y las entradas quitadas siguen existiendo en el
         * historial real de la pestaña; un atrás del navegador que las
         * alcanza (con el documento restaurado de la caché de
         * atrás/adelante, donde no hay sincronización `init` que
         * repare) dejaba el índice sobre la entrada anterior a ellas.
         * El tope del rastro quedaba diciendo «ficha» con la pantalla
         * en el catálogo, y el push siguiente a esa misma ficha se lo
         * tragaba la guarda de «ya está en el tope»: el «Volver»
         * posterior apuntaba una entrada más abajo (el catálogo en su
         * página 1) en vez de a la pantalla de la que se venía.
         *
         * En el modelo de secuencia de pantallas, la pantalla que la
         * travesía acaba de mostrar se inserta tras la posición
         * actual y pasa a ser el tope: su «Volver» apunta a la
         * pantalla que se acaba de dejar, que es el camino real. Las
         * entradas que la travesía saltó por encima quedan fuera del
         * rastro, igual que las desapila un paso confirmado.
         */
        trail.stack.splice(trail.index + 1, 0, href);
        trail.index += 1;
      }
    }
    writeHistoryTrail({ ...trail, lastHistoryLength: historyLength });
    return;
  }

  /** `init` y `push` comparten la lógica de navegación nueva. */
  if (trail.stack[trail.index] === href) {
    writeHistoryTrail({ ...trail, lastHistoryLength: historyLength });
    return;
  }

  const grew =
    typeof trail.lastHistoryLength === "number"
      ? historyLength > trail.lastHistoryLength
      : kind === "push";

  if (grew) {
    trail.stack = trail.stack.slice(0, trail.index + 1);
    trail.stack.push(href);
    trail.index += 1;
  } else if (trail.stack.includes(href)) {
    if (kind === "init" && !isFreshPopArrivalTo(href)) {
      /**
       * Carga completa que aterriza en una URL ya presente en la pila SIN
       * ser un paso atrás/adelante: una redirección canónica o un
       * `replace` del navegador sustituyó la entrada actual por esta URL
       * (p. ej. la redirección de `/dashboard`, la normalización de una
       * ruta o un enlace compartido abierto en la misma pestaña). La
       * entrada actual del rastro se sustituye igual que la del
       * historial y la posición se conserva. Mover el índice a la
       * ocurrencia antigua truncaba el rastro: el botón «Volver» se
       * quedaba sin historial interno y caía a su respaldo (en las
       * vistas con el «Volver» global, la página principal), que es el
       * salto a home que reportó Jose (2026-12-05). Un atrás/adelante
       * con recarga completa sí dejó su llegada «pop» persistida al
       * dispararse el `popstate`, y ese caso conserva el movimiento
       * del índice de abajo.
       */
      trail.stack[trail.index] = href;
    } else {
      /** Sin crecimiento y con la URL ya en la pila: una travesía que no dejó
       *  `popstate` consumible (p. ej. retorno con recarga completa). Se mueve
       *  el índice a la ocurrencia más cercana, como en un `pop`. */
      trail.index = nearestStackIndex(trail.stack, href, trail.index);
    }
  } else if (
    kind === "init" &&
    (isFreshPopArrivalTo(href) || isBackForwardDocumentLoad())
  ) {
    /**
     * Travesía atrás/adelante con recarga completa hacia una URL que
     * el rastro NO tiene (segunda reapertura del 2026-12-17, la otra
     * mitad del defecto de la rama `pop`): tras un «Volver» del sitio
     * confirmado, el rastro quedó desapilado hasta el catálogo y la
     * ficha salió de la pila, pero sigue en el historial real; el
     * atrás del navegador la recarga como documento nuevo y esta
     * sincronización `init`, sin coincidencia en la pila ni
     * crecimiento del historial, caía en el `replace` de abajo y
     * SOBRESCRIBÍA la entrada del catálogo con la de la ficha. El
     * «Volver» de esa ficha apuntaba entonces a lo que hubiera antes
     * del catálogo (su página 1, con su posición guardada al pie),
     * que es el aterrizaje cazado en la sesión viva.
     *
     * Las señales de travesía son las de siempre: la llegada «pop»
     * persistida por el documento anterior al dispararse el
     * `popstate`, o el tipo de navegación `back_forward` del propio
     * documento. Una redirección canónica o un `replace` del
     * navegador (el caso del `replace` de abajo) no trae ninguna de
     * las dos: su tipo es `navigate`/`reload` y nadie persistió una
     * llegada a su destino. Siendo travesía, la pantalla mostrada se
     * inserta tras la posición actual y pasa a ser el tope, como en
     * la reparación de la rama `pop`: su «Volver» apunta a la
     * pantalla que se acaba de dejar (el catálogo con su página y su
     * posición), que es el camino real.
     */
    trail.stack.splice(trail.index + 1, 0, href);
    trail.index += 1;
  } else {
    /** `replace`: la entrada actual cambia de URL (query de filtros u
     *  orden del catálogo) sin crear un paso nuevo en el historial. */
    trail.stack[trail.index] = href;
  }
  writeHistoryTrail({ ...trail, lastHistoryLength: historyLength });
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

/**
 * Objetivo de un paso atrás REAL desde `currentHref`, reparando el rastro
 * si quedó desincronizado del historial de la pestaña.
 *
 * Defecto reportado por Jose (2026-12-05) en el recorrido inicio → menú
 * «Ver por marcas» → marca Ajax → producto: el botón «Volver» no
 * respondía al primer toque (dos o tres toques) y al moverse aterrizaba
 * en inicio. La causa: si la entrada anterior del rastro es la MISMA URL
 * actual (un duplicado que la sincronización puede dejar cuando una
 * navegación se registra de más o una travesía sin cambio de ruta
 * desfasó el espejo), los botones «Volver» interpretaban «no hay paso
 * distinto» y caían a su rama de respaldo, que hace `push` del destino
 * en vez de un paso atrás: el push apila otra entrada, el siguiente
 * toque vuelve a la misma página (toque «muerto») y, al agotarse el
 * índice del rastro, el respaldo del listado de marca («/») convierte
 * el fallo en un salto a inicio.
 *
 * Esta función colapsa en el propio rastro las entradas anteriores
 * idénticas a la URL actual (retroceder a la misma URL no es un paso
 * real) y devuelve el destino distinto al que debe apuntar un único
 * `history.back()`; `null` si no queda ningún paso interno distinto.
 * Cada toque de «Volver» ejecuta así exactamente un paso real.
 */
export function historyBackTarget(currentHref: string): string | null {
  const trail = readHistoryTrail();
  const { stack } = trail;
  let index = trail.index;
  if (index < 0 || index >= stack.length) return null;
  if (stack[index] !== currentHref && typeof window !== "undefined") {
    /**
     * Reparación al toque (2026-12-19, la otra mitad del «a veces
     * salta 2 pasos» de Jose): la sincronización del rastro corre en
     * efectos tras cada navegación y puede ir POR DETRÁS de la
     * pantalla real (ficha pesada, dispositivo lento, toque rápido):
     * el tope del rastro queda en la página ANTERIOR y la página
     * actual aún no está registrada. Sin reparación, el objetivo se
     * calculaba desde ese tope viejo: el «Volver» de la ficha saltaba
     * al paso anterior al listado (la marca), dos niveles desde el
     * asiento del usuario, y solo «a veces» — cuando la sincronización
     * llegaba tarde. La reparación usa solo hechos del propio
     * historial de la pestaña, nunca adivina:
     * - Si `history.length` creció desde la última sincronización,
     *   hubo un push sin registrar: la página actual se apila como lo
     *   haría la sincronización (descartando el «adelante») y el paso
     *   atrás es el tope anterior, la página de la que se vino.
     * - Si no creció y la URL actual ya está en la pila, fue una
     *   travesía cuya sincronización «pop» va detrás: el índice se
     *   mueve a su ocurrencia más cercana, igual que hace la rama
     *   `pop` de `syncHistoryTrail`.
     * En cualquier otro desfase se conserva el cálculo de siempre.
     */
    const lastLen =
      typeof trail.lastHistoryLength === "number"
        ? trail.lastHistoryLength
        : -1;
    if (window.history.length > lastLen) {
      const nextStack = [...stack.slice(0, index + 1), currentHref];
      writeHistoryTrail({
        stack: nextStack,
        index: index + 1,
        lastHistoryLength: window.history.length,
      });
      return stack[index] ?? null;
    }
    const found = nearestStackIndex(stack, currentHref, index);
    if (found >= 0) {
      index = found;
      writeHistoryTrail({
        ...trail,
        stack,
        index,
        lastHistoryLength: window.history.length,
      });
    }
  }
  if (index <= 0) return null;
  let repaired = false;
  while (index > 0 && stack[index - 1] === currentHref) {
    index -= 1;
    repaired = true;
  }
  if (repaired) {
    writeHistoryTrail({ ...trail, stack, index });
  }
  if (index <= 0) return null;
  const target = stack[index - 1];
  return target && target !== currentHref ? target : null;
}

/**
 * Confirma en el rastro un paso atrás del sitio hacia `targetHref`
 * ANTES de navegar: desapila el rastro hasta la ocurrencia más
 * reciente del destino (la posición que ese destino ocupaba en el
 * camino real) y deja el índice sobre él.
 *
 * Defecto de las rondas nocturnas del 2026-12-17: los botones «Volver»
 * hacían `router.back()`, así que el paso atrás del sitio movía el
 * puntero del historial en vez de añadir el paso a la secuencia de
 * pantallas; el atrás del navegador que venía después NO volvía a la
 * pantalla que el usuario acababa de dejar (la ficha), sino que seguía
 * retrocediendo por debajo de ella y aterrizaba en lo que hubiera
 * antes del origen (el carrito, una ficha vieja, otra variante del
 * catálogo). La orden de Jose es el camino real: la secuencia de
 * pantallas vistas manda, por las tres vías.
 *
 * Con el rastro ya desapilado, el botón navega al destino creando una
 * entrada NUEVA del historial: el historial del navegador crece con la
 * pantalla real que se está mostrando y el atrás del navegador la
 * deshace paso a paso (ficha → catálogo → paso anterior), mientras el
 * rastro lógico ya quedó en el destino, así que un segundo «Volver»
 * continúa hacia el paso anterior del camino en vez de oscilar entre
 * las dos últimas pantallas. La sincronización del aterrizaje ve la
 * URL ya en el tope del rastro y la conserva (ver `syncHistoryTrail`),
 * sin duplicarla.
 *
 * La entrada nueva se crea con una navegación de DOCUMENTO
 * (`window.location.assign`), no con `router.push` (reapertura del
 * 2026-12-17): el vuelo del router entre los árboles (pub)/(main)
 * puede ser descartado por el cliente (el servidor responde 500 a la
 * petición de vuelo hacia URLs que el proxy deja en el otro árbol) y
 * un push descartado dejaba ESTE rastro ya confirmado pero la pantalla
 * sin moverse: el primer clic moría en la ficha y el segundo empujaba
 * otra entrada del listado, el duplicado que el atrás recorría
 * después. La navegación de documento no se descarta y crea
 * exactamente una entrada; las señales del regreso (este rastro, la
 * llegada registrada, las memorias de posición) viven en
 * sessionStorage y sobreviven a la carga.
 *
 * Devuelve `false` si el destino no está en el rastro por debajo de la
 * posición actual (rastro desfasado): el llamador conserva entonces el
 * comportamiento anterior (`router.back()`).
 */
export function commitHistoryBackStep(targetHref: string): boolean {
  if (typeof window === "undefined" || !targetHref) return false;
  const trail = readHistoryTrail();
  if (trail.index <= 0 || trail.stack.length === 0) return false;
  let found = -1;
  for (let i = trail.index - 1; i >= 0; i -= 1) {
    if (trail.stack[i] === targetHref) {
      found = i;
      break;
    }
  }
  if (found < 0) return false;
  writeHistoryTrail({
    stack: trail.stack.slice(0, found + 1),
    index: found,
    lastHistoryLength: window.history.length,
  });
  return true;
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
/**
 * Destino del último `popstate`, para consumidores que necesitan saber si
 * el aterrizaje actual fue un paso atrás (p. ej. el header, que restaura el
 * menú «Categorías» abierto solo al volver a la vista que lo tenía). A
 * diferencia de la señal de scroll, NO se consume al leerla: la limpia la
 * siguiente sincronización que no sea `pop` (una navegación nueva la
 * supera). Vive en memoria, no en el rastro guardado.
 */
let lastPopHref: string | null = null;
let popTrackingInitialized = false;

/**
 * Llegada «pop» durable (sessionStorage): el mismo dato que `lastPopHref`
 * pero persistido en el momento del `popstate`, con su marca de tiempo.
 *
 * La versión en memoria no bastaba para la restauración del menú
 * «Categorías»: cualquier sincronización del rastro que no fuera `pop`
 * entre el `popstate` y el efecto del header la ponía a `null` y la
 * restauración fallaba en silencio (la foto se consumía sin aplicarse).
 * Persistida, el consumidor la valida contra la foto que quiere restaurar
 * (la llegada debe ser al mismo destino y POSTERIOR al guardado de la
 * foto), sin depender del orden de efectos ni de remontajes del header.
 */
const LAST_POP_ARRIVAL_KEY = "gc:last-pop-arrival";

export type LastPopArrival = { href: string; at: number };

function persistLastPopArrival(href: string): void {
  if (typeof window === "undefined") return;
  try {
    const arrival: LastPopArrival = { href, at: Date.now() };
    window.sessionStorage.setItem(
      LAST_POP_ARRIVAL_KEY,
      JSON.stringify(arrival),
    );
  } catch {
    /* storage lleno o bloqueado */
  }
}

/**
 * ¿La última llegada «pop» persistida es a `href` y reciente? Distingue un
 * atrás/adelante con recarga completa (el `popstate` la persistió justo
 * antes de la descarga) de una carga nueva que coincide con una URL ya
 * visitada. La ventana es corta a propósito: la llegada se escribe en el
 * momento del gesto, y la recarga que lo sigue llega en segundos.
 */
export function isFreshPopArrivalTo(href: string, maxAgeMs = 60_000): boolean {
  const arrival = readLastPopArrival();
  if (!arrival || arrival.href !== href) return false;
  return Date.now() - arrival.at <= maxAgeMs;
}

/** Última llegada por paso atrás/adelante registrada, o `null` si no hay ninguna en la sesión. */
export function readLastPopArrival(): LastPopArrival | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LAST_POP_ARRIVAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastPopArrival>;
    if (typeof parsed.href !== "string" || typeof parsed.at !== "number") {
      return null;
    }
    return { href: parsed.href, at: parsed.at };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Llegada por «paso atrás» con los botones «Volver» del propio sitio  */
/* (ficha de producto y listados).                                     */
/*                                                                     */
/* Esos botones navegan al paso anterior del rastro cuando hay        */
/* pero la restauración del menú «Categorías» dependiendo SOLO de la   */
/* señal de `popstate` falló en vivo en esa ruta: en la cadena         */
/* inicio → Categorías → hoja → producto → Volver → listado → Volver   */
/* → inicio, al aterrizar en el inicio la llegada «pop» que el header  */
/* espera no estaba registrada a tiempo (o no casaba), la foto se      */
/* consumía sin aplicarse y el menú quedaba cerrado y reiniciado en    */
/* el panel raíz. El gesto atrás del navegador y el botón de la        */
/* página son el MISMO paso atrás para el usuario, así que el botón    */
/* registra su propia llegada durable en el clic, ANTES de navegar,    */
/* con el destino exacto que ya conoce (la entrada anterior del        */
/* rastro o el respaldo de la plantilla) y su marca de tiempo —        */
/* necesariamente posterior al guardado de la foto que deba            */
/* restaurar. El header la valida igual que la llegada «pop»: mismo    */
/* destino y posterior a la foto. Una carga directa o una navegación   */
/* nueva nunca escriben este registro, así que no puede reabrir el     */
/* menú en llegadas que no vengan de un paso atrás del sitio.          */
/* ------------------------------------------------------------------ */

const LAST_BACK_ARRIVAL_KEY = "gc:last-back-arrival";

export type LastBackArrival = { href: string; at: number };

/** Registra que el sitio está volviendo a `href` con su botón «Volver». Llamar en el clic, antes de navegar. */
export function recordBackStepArrival(href: string): void {
  if (typeof window === "undefined" || !href) return;
  try {
    const arrival: LastBackArrival = { href, at: Date.now() };
    window.sessionStorage.setItem(
      LAST_BACK_ARRIVAL_KEY,
      JSON.stringify(arrival),
    );
  } catch {
    /* storage lleno o bloqueado */
  }
}

/** Última llegada por botón «Volver» registrada, o `null` si no hay ninguna en la sesión. */
export function readLastBackArrival(): LastBackArrival | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LAST_BACK_ARRIVAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastBackArrival>;
    if (typeof parsed.href !== "string" || typeof parsed.at !== "number") {
      return null;
    }
    return { href: parsed.href, at: parsed.at };
  } catch {
    return null;
  }
}

export function initPopNavigationTracking(): void {
  if (popTrackingInitialized || typeof window === "undefined") return;
  popTrackingInitialized = true;
  window.addEventListener("popstate", () => {
    pendingPopHref = currentHistoryHref();
    lastPopHref = pendingPopHref;
    persistLastPopArrival(pendingPopHref);
  });
}

/** Destino del último paso atrás/adelante, o `null` si el último movimiento no fue un `pop`. */
export function peekLastPopHref(): string | null {
  return lastPopHref;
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
