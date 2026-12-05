/**
 * Navegación listado ↔ ficha y ficha ↔ ficha (`?from=` + pila en sessionStorage).
 */

import {
  historyBackTarget,
  historyTrailBackHref,
  historyTrailCanGoBack,
} from "@/lib/history-trail";

const PRODUCT_DETAIL_SLUG_RE =
  /^\/products\/(?!(?:featured|offers)$)[^/]+\/?$/;

const PRODUCT_NAV_STACK_KEY = "gc:storefront-product-nav";

/** Listado general de catálogo (fallback de “Volver” sin historial interno). */
export const STOREFRONT_CATALOG_PATH = "/products";

/**
 * Padre lógico de una ruta del storefront: el respaldo del botón «Volver»
 * cuando NO hay historial interno (aterrizaje directo o enlace compartido).
 * Regla de Jose (2026-12-05): sin historial, el regreso es al padre lógico
 * (la sección o el índice al que la vista pertenece), nunca a la página
 * principal a secas salvo que la vista ya sea de primer nivel y home sea
 * de verdad su padre.
 */
export function storefrontLogicalParentHref(
  pathname: string | null | undefined,
): string {
  const path = normalizeStorefrontFromPath(pathname ?? null);
  if (!path || path === "/") return "/";
  /** El carrito se recorre desde el catálogo; el checkout, desde el carrito. */
  if (path === "/cart") return STOREFRONT_CATALOG_PATH;
  if (path.startsWith("/cart/")) return "/cart";
  if (path === "/checkout") return "/cart";
  /** Un servicio cuelga del índice de servicios. */
  if (path.startsWith("/services/")) return "/services";
  /** Una hoja del árbol de categorías cuelga de su familia; la familia, del índice. */
  if (path.startsWith("/catalog/")) {
    const parent = path.slice(0, path.lastIndexOf("/"));
    return parent === "/catalog" ? "/categories" : parent;
  }
  if (path === "/categories") return "/";
  /** La cuenta cuelga de su raíz. */
  if (path.startsWith("/profile/")) return "/profile";
  /** Regla general: la vista padre es la ruta sin su último segmento. */
  const parent = path.slice(0, path.lastIndexOf("/"));
  return parent || "/";
}

export function normalizeStorefrontFromPath(
  raw: string | null | undefined,
): string | null {
  if (!raw || typeof raw !== "string") return null;
  let path = raw.trim();
  if (!path) return null;
  try {
    if (path.startsWith("http://") || path.startsWith("https://")) {
      path = new URL(path).pathname;
    }
  } catch {
    return null;
  }
  const q = path.indexOf("?");
  if (q >= 0) path = path.slice(0, q);
  const h = path.indexOf("#");
  if (h >= 0) path = path.slice(0, h);
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path || null;
}

/** ¿La ruta es un listado desde el que tiene sentido preservar migas? */
export function isStorefrontListingPath(pathname: string): boolean {
  const path = normalizeStorefrontFromPath(pathname);
  if (!path) return false;
  if (
    path === "/products" ||
    path === "/products/featured" ||
    path === "/products/offers"
  ) {
    return true;
  }
  if (path.startsWith("/catalog/")) return true;
  if (path.startsWith("/brands/") && path !== "/brands") return true;
  return false;
}

export function isStorefrontProductDetailPath(pathname: string): boolean {
  const path = normalizeStorefrontFromPath(pathname);
  return Boolean(path && PRODUCT_DETAIL_SLUG_RE.test(path));
}

export function isStorefrontBackTargetPath(pathname: string): boolean {
  return (
    isStorefrontListingPath(pathname) || isStorefrontProductDetailPath(pathname)
  );
}

function readProductNavStack(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(PRODUCT_NAV_STACK_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function writeProductNavStack(stack: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      PRODUCT_NAV_STACK_KEY,
      JSON.stringify(stack.slice(-20)),
    );
  } catch {
    /* storage lleno o bloqueado */
  }
}

export function currentStorefrontLocationHref(): string {
  if (typeof window === "undefined") return "";
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * Registra la ficha actual.
 * Si se llega desde un listado (menú / catálogo), se reinicia la pila:
 * no se mezcla con un producto de otra navegación.
 */
export function recordStorefrontProductVisit(fromPath?: string | null): void {
  if (typeof window === "undefined") return;
  const path = currentStorefrontLocationHref();
  if (!path.startsWith("/")) return;
  const pathname = normalizeStorefrontFromPath(path);
  if (!pathname || !isStorefrontProductDetailPath(pathname)) return;

  const from = normalizeStorefrontFromPath(fromPath);
  const continuesProductChain = Boolean(
    from && isStorefrontProductDetailPath(from),
  );
  if (!continuesProductChain) {
    writeProductNavStack([path]);
    return;
  }

  const stack = readProductNavStack();
  if (stack[stack.length - 1] === path) return;
  stack.push(path);
  writeProductNavStack(stack);
}

/**
 * Quita la ficha actual y devuelve la anterior (producto o listado con query).
 */
export function consumeStorefrontProductBackHref(): string | null {
  if (typeof window === "undefined") return null;
  const stack = readProductNavStack();
  if (stack.length < 2) return null;
  stack.pop();
  const previous = stack[stack.length - 1] ?? null;
  writeProductNavStack(stack);
  return previous;
}

export function resetStorefrontProductNavStack(): void {
  writeProductNavStack([]);
}

/**
 * Al volver con el historial real del navegador, la pila interna deja de
 * reflejar la ficha visible: se retira la ficha actual si era el tope,
 * para que un aterrizaje posterior sin historial no reutilice rutas viejas.
 */
export function noteStorefrontProductHistoryBack(): void {
  if (typeof window === "undefined") return;
  const stack = readProductNavStack();
  if (stack.length === 0) return;
  if (stack[stack.length - 1] === currentStorefrontLocationHref()) {
    stack.pop();
    writeProductNavStack(stack);
  }
}

export function scrollStorefrontToPageTop(): void {
  if (typeof window === "undefined") return;
  window.scrollTo({ top: 0, left: 0, behavior: "auto" });
}

/**
 * Hay una entrada previa en el historial de la pestaña que pertenece a
 * esta sesión del sitio: `router.back()` volvería a ella (listado con su
 * página y su scroll) en vez de salir del sitio.
 *
 * La señal es el rastro propio en sessionStorage (`lib/history-trail`,
 * sincronizado en cada cambio de ruta): Next.js 16 ya no expone
 * `history.state.idx` y `document.referrer` no cambia en navegaciones SPA,
 * así que las heurísticas anteriores nunca detectaban el historial interno
 * y el botón «Volver» siempre empujaba la ruta del `?from=` desde arriba.
 */
export function canGoBackInternally(): boolean {
  return historyTrailCanGoBack();
}

/** URL de la entrada anterior del historial interno, si existe. */
export function storefrontHistoryBackHref(): string | null {
  return historyTrailBackHref();
}

/**
 * Destino de un paso atrás real desde `currentHref`: como
 * `storefrontHistoryBackHref`, pero reparando el rastro si su entrada
 * anterior es la propia URL actual (duplicado que convertía el toque en
 * un `push` de respaldo y luego en un salto a inicio). Ver
 * `historyBackTarget` en `lib/history-trail`.
 */
export function resolveHistoryBackTarget(currentHref: string): string | null {
  return historyBackTarget(currentHref);
}

/**
 * `?from=` solo se conserva al abrir un producto desde un listado o
 * desde otra ficha. Una búsqueda (`?q=`) no es la ubicación del producto.
 */
export function storefrontProductFromPath(
  pathname?: string | null,
  searchQuery?: string | null,
): string | null {
  if (typeof searchQuery === "string" && searchQuery.trim()) return null;
  const from = normalizeStorefrontFromPath(pathname);
  if (!from) return null;
  if (isStorefrontListingPath(from) || isStorefrontProductDetailPath(from)) {
    return from;
  }
  return null;
}

/**
 * Origen completo (ruta + query) al enlazar una ficha desde un listado.
 * En listados se conserva la query del catálogo (página, filtros, orden)
 * para que el «Volver» de respaldo —cuando no hay historial interno—
 * aterrice en la misma página del listado y no en la primera; la búsqueda
 * (`?q=`) sigue sin contar como ubicación y el `from` anidado se descarta.
 * Desde otra ficha basta la ruta: la cadena se resuelve con la pila.
 */
export function storefrontProductFromHref(
  pathname?: string | null,
  rawSearch?: string | null,
): string | null {
  const from = normalizeStorefrontFromPath(pathname);
  if (!from) return null;
  if (isStorefrontProductDetailPath(from)) return from;
  if (!isStorefrontListingPath(from)) return null;
  const params = new URLSearchParams(rawSearch ?? "");
  if ((params.get("q") ?? "").trim()) return null;
  params.delete("from");
  const qs = params.toString();
  return qs ? `${from}?${qs}` : from;
}

/**
 * Normaliza un `?from=` recibido conservando la query cuando el origen
 * es un listado (misma regla que `storefrontProductFromHref`); para el
 * resto de orígenes devuelve solo la ruta, como `normalizeStorefrontFromPath`.
 */
export function normalizeStorefrontFromHref(
  raw: string | null | undefined,
): string | null {
  if (!raw || typeof raw !== "string") return null;
  let path = raw.trim();
  if (!path) return null;
  try {
    if (path.startsWith("http://") || path.startsWith("https://")) {
      const url = new URL(path);
      path = `${url.pathname}${url.search}`;
    }
  } catch {
    return null;
  }
  const hashIndex = path.indexOf("#");
  if (hashIndex >= 0) path = path.slice(0, hashIndex);
  const queryIndex = path.indexOf("?");
  const pathname = queryIndex >= 0 ? path.slice(0, queryIndex) : path;
  const query = queryIndex >= 0 ? path.slice(queryIndex + 1) : "";
  const normalizedPath = normalizeStorefrontFromPath(pathname);
  if (!normalizedPath) return null;
  if (!query || !isStorefrontListingPath(normalizedPath)) {
    return normalizedPath;
  }
  const params = new URLSearchParams(query);
  params.delete("from");
  const qs = params.toString();
  return qs ? `${normalizedPath}?${qs}` : normalizedPath;
}

export function buildStorefrontProductHref(
  slug: string,
  fromPathname?: string | null,
  rawSearch?: string | null,
): string {
  const base = `/products/${encodeURIComponent(slug)}`;
  const from = storefrontProductFromHref(fromPathname, rawSearch);
  if (!from) return base;
  const fromBase = from.split("?")[0] ?? from;
  if (fromBase === base) return base;
  return `${base}?from=${encodeURIComponent(from)}`;
}
