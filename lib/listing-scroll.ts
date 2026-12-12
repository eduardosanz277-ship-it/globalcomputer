/**
 * Posición de scroll guardada de los listados de productos
 * (sessionStorage, por pestaña).
 *
 * Reporte de Jose (2026-12-12): «Cuando abro un producto y después doy
 * paso atrás, me abre en el inicio del catálogo; necesito que la vista se
 * mantenga en el mismo producto que abrí para seguir deslizando».
 *
 * La restauración nativa de Next/el navegador no basta en los listados:
 * la página se remonta y su altura crece mientras cargan las imágenes,
 * así que la posición guardada se recorta y la vista cae arriba. Aquí se
 * guarda, por URL exacta del listado (ruta + query: la página de la
 * paginación y los filtros viven en la query), la posición `scrollY` y
 * el slug del último producto abierto desde ese listado; el componente
 * del catálogo (`StorefrontProductCatalog`) la restaura al montar SOLO
 * cuando la llegada es un paso atrás a esa misma URL (señales de
 * `lib/history-trail`: llegada «pop» persistida o llegada registrada por
 * los botones «Volver» del sitio), nunca en una navegación nueva, que
 * sigue arrancando arriba como siempre.
 */

const LISTING_SCROLL_KEY = "gc:listing-scroll:v1";
const MAX_ENTRIES = 20;

export type ListingScrollEntry = {
  /** Posición vertical del documento al salir del listado. */
  y: number;
  /** Slug del producto abierto desde el listado (ancla de respaldo). */
  slug: string | null;
  /** Última vez que se guardó la posición (ms). */
  at: number;
  /**
   * Clave de la llegada «atrás» ya restaurada con esta entrada
   * (`pop:<marca de tiempo>` o `bf:<origen del documento>`): una misma
   * llegada no restaura dos veces (remontajes del componente, doble
   * efecto en desarrollo, etc.).
   */
  restoredFor?: string;
};

type ListingScrollMap = Record<string, ListingScrollEntry>;

function readMap(): ListingScrollMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(LISTING_SCROLL_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return {};
    const map: ListingScrollMap = {};
    for (const [href, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      const entry = value as Partial<ListingScrollEntry> | null;
      if (
        entry &&
        typeof entry.y === "number" &&
        typeof entry.at === "number"
      ) {
        map[href] = {
          y: entry.y,
          slug: typeof entry.slug === "string" ? entry.slug : null,
          at: entry.at,
          restoredFor:
            typeof entry.restoredFor === "string"
              ? entry.restoredFor
              : undefined,
        };
      }
    }
    return map;
  } catch {
    return {};
  }
}

function writeMap(map: ListingScrollMap): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(map).sort((a, b) => b[1].at - a[1].at);
    const trimmed = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
    window.sessionStorage.setItem(LISTING_SCROLL_KEY, JSON.stringify(trimmed));
  } catch {
    /* storage lleno o bloqueado */
  }
}

/**
 * Guarda la posición actual del listado `href`. Si se pasa `slug` (clic
 * en una tarjeta), queda como ancla; sin slug se conserva el que ya
 * tuviera la entrada de ese mismo listado.
 */
export function saveListingScroll(
  href: string,
  y: number,
  slug?: string | null,
): void {
  if (typeof window === "undefined" || !href) return;
  const map = readMap();
  const previous = map[href];
  map[href] = {
    y,
    slug: slug !== undefined ? slug : (previous?.slug ?? null),
    at: Date.now(),
    restoredFor: previous?.restoredFor,
  };
  writeMap(map);
}

/** Entrada guardada para `href`, o `null` si no hay ninguna. */
export function readListingScroll(href: string): ListingScrollEntry | null {
  if (typeof window === "undefined" || !href) return null;
  return readMap()[href] ?? null;
}

/** Marca la entrada de `href` como ya restaurada para la llegada `arrivalKey`. */
export function markListingScrollRestored(
  href: string,
  arrivalKey: string,
): void {
  if (typeof window === "undefined" || !href) return;
  const map = readMap();
  const entry = map[href];
  if (!entry) return;
  map[href] = { ...entry, restoredFor: arrivalKey };
  writeMap(map);
}
