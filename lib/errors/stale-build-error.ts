/**
 * Errores de «build viejo»: la pestaña del cliente se cargó con un despliegue
 * anterior y el servidor ya sirve otro. Sin protección de skew, los archivos
 * JS del build anterior dejan de existir en el dominio: la siguiente
 * navegación o carga diferida revienta con ChunkLoadError o un fallo de
 * importación dinámica, y el boundary mostraba «No se pudo cargar esta
 * sección» sin salida (Reintentar pide el mismo payload con los mismos
 * chunks ausentes y repite el error; lo grabó Jose el 2026-12-12 tras una
 * mañana de despliegues seguidos).
 *
 * La única salida real es UNA recarga completa: trae el HTML y los chunks
 * del despliegue vigente. El carrito vive en localStorage
 * (`gc-store-cart`), así que la recarga no pierde ni un producto.
 */

const STALE_BUILD_PATTERNS = [
  "chunkloaderror",
  "loading chunk",
  "failed to load chunk",
  "failed to fetch dynamically imported module",
  "error loading dynamically imported module",
  "importing a module script failed",
  "failed to find server action",
  "server action was not found",
  "failed to fetch rsc payload",
] as const;

function errorTextChain(error: unknown, depth = 0): string {
  if (depth > 4 || error == null) return "";
  const parts: string[] = [];
  if (error instanceof Error) {
    if (error.name) parts.push(error.name);
    if (error.message) parts.push(error.message);
    if (error.cause != null) parts.push(errorTextChain(error.cause, depth + 1));
  } else if (typeof error === "string") {
    parts.push(error);
  } else if (typeof error === "object") {
    const obj = error as { name?: unknown; message?: unknown };
    if (typeof obj.name === "string") parts.push(obj.name);
    if (typeof obj.message === "string") parts.push(obj.message);
  }
  return parts.join(" ");
}

/** `true` si el error huele a despliegue cambiado bajo una sesión abierta. */
export function isStaleBuildError(error: unknown): boolean {
  const text = errorTextChain(error).toLowerCase();
  if (!text) return false;
  return STALE_BUILD_PATTERNS.some((pattern) => text.includes(pattern));
}

export const STALE_BUILD_RECOVERY_KEY = "gc-stale-build-recovery-at";
/** Ventana anti-bucle: como mucho una recarga automática por ventana. */
const RECOVERY_WINDOW_MS = 30_000;

/**
 * Recarga la página UNA vez si el último rescate fue hace más que la ventana.
 * Devuelve `true` si disparó la recarga. Sin red no hay recarga (la haría el
 * navegador contra una página sin conexión y se perdería la vista actual:
 * ese caso lo sigue contando el boundary como error de conexión). Si
 * sessionStorage no está disponible, no se recarga a ciegas.
 */
export function tryStaleBuildRecovery(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return false;
  }
  try {
    const raw = sessionStorage.getItem(STALE_BUILD_RECOVERY_KEY);
    const last = raw ? Number(raw) : 0;
    if (Number.isFinite(last) && last > 0 && Date.now() - last < RECOVERY_WINDOW_MS) {
      return false;
    }
    sessionStorage.setItem(STALE_BUILD_RECOVERY_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
