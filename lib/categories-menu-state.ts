/**
 * Foto del menú «Categorías» abierto, para restaurarlo al volver.
 *
 * Cuando el usuario entra a una categoría desde el menú «Categorías»
 * (drawer móvil en el panel de Categorías o mega menú de escritorio) se
 * guarda esta foto en sessionStorage: la vista que tenía el menú abierto
 * (`returnTo`, ruta + query), la pila de paneles del drawer y la familia
 * activa. Al aterrizar de nuevo en `returnTo` con un paso atrás real
 * (`peekLastPopHref` de `lib/history-trail`), el header la restaura tal
 * como quedó — drawer abierto en el panel de Categorías, familia
 * desplegada — para que el usuario entre a otra categoría sin reabrir el
 * menú a mano. La foto se consume al aterrizar en `returnTo` (abra o no):
 * una navegación nueva a esa vista no hereda un menú abierto viejo, y las
 * navegaciones que no vienen de este flujo nunca lo abren solas.
 */

const CATEGORIES_MENU_SNAPSHOT_KEY = "gc:categories-menu-open";
const SNAPSHOT_TTL_MS = 30 * 60 * 1000;

export type CategoriesMenuSnapshot = {
  /** URL (ruta + query) de la vista que tenía el menú abierto. */
  returnTo: string;
  /** Pila de paneles del drawer móvil al salir, p. ej. `["root", "categories"]`. */
  mobilePanelKinds: string[];
  /** Familias desplegadas en el acordeón móvil al salir (puede haber varias). */
  mobileFamilyIds: string[];
  /** Familia activa de la cascada de escritorio al salir (hover), si aplica. */
  familyId: string | null;
  savedAt: number;
};

export function saveCategoriesMenuSnapshot(
  snapshot: Omit<CategoriesMenuSnapshot, "savedAt">,
): void {
  if (typeof window === "undefined") return;
  try {
    const full: CategoriesMenuSnapshot = {
      ...snapshot,
      savedAt: Date.now(),
    };
    window.sessionStorage.setItem(
      CATEGORIES_MENU_SNAPSHOT_KEY,
      JSON.stringify(full),
    );
  } catch {
    /* storage lleno o bloqueado */
  }
}

export function readCategoriesMenuSnapshot(): CategoriesMenuSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(CATEGORIES_MENU_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CategoriesMenuSnapshot>;
    if (
      typeof parsed.returnTo !== "string" ||
      !Array.isArray(parsed.mobilePanelKinds) ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > SNAPSHOT_TTL_MS
    ) {
      return null;
    }
    return {
      returnTo: parsed.returnTo,
      mobilePanelKinds: parsed.mobilePanelKinds.filter(
        (kind): kind is string => typeof kind === "string",
      ),
      mobileFamilyIds: Array.isArray(parsed.mobileFamilyIds)
        ? parsed.mobileFamilyIds.filter(
            (kind): kind is string => typeof kind === "string",
          )
        : [],
      familyId: typeof parsed.familyId === "string" ? parsed.familyId : null,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function clearCategoriesMenuSnapshot(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(CATEGORIES_MENU_SNAPSHOT_KEY);
  } catch {
    /* storage lleno o bloqueado */
  }
}
