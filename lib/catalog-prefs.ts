/**
 * Preferencias de listado del visitante (tamaño de página y orden),
 * recordadas en SU navegador entre sesiones.
 *
 * La URL sigue siendo la fuente de verdad de cada vista: la
 * preferencia solo se aplica al llegar a un listado cuya URL no trae
 * ese parámetro (un enlace compartido con `?size=` o `?sort=` manda
 * siempre sobre lo guardado). Vive en localStorage como el carrito
 * (`gc-store-cart`): ningún dato sensible, solo cómo le gusta al
 * cliente ver los listados.
 */
import {
  STOREFRONT_CATALOG_PAGE_SIZE_OPTIONS,
  type StorefrontCatalogSort,
} from "@/modules/catalog/storefront-catalog.shared";

export type CatalogPrefs = {
  pageSize?: number;
  sort?: StorefrontCatalogSort;
};

export const GC_CATALOG_PREFS_STORAGE_KEY = "gc-catalog-prefs";

const SORT_VALUES: readonly string[] = [
  "relevance",
  "price_asc",
  "price_desc",
  "name_asc",
  "name_desc",
  "date_desc",
  "date_asc",
];

/** Lee las preferencias de listado recordadas en este navegador. */
export function readCatalogPrefs(): CatalogPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(GC_CATALOG_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const prefs: CatalogPrefs = {};
    if (
      typeof parsed.pageSize === "number" &&
      (STOREFRONT_CATALOG_PAGE_SIZE_OPTIONS as readonly number[]).includes(
        parsed.pageSize,
      )
    ) {
      prefs.pageSize = parsed.pageSize;
    }
    if (typeof parsed.sort === "string" && SORT_VALUES.includes(parsed.sort)) {
      prefs.sort = parsed.sort as StorefrontCatalogSort;
    }
    return prefs;
  } catch {
    return {};
  }
}

/** Guarda (fusionando) las preferencias de listado del visitante. */
export function saveCatalogPrefs(patch: CatalogPrefs): void {
  if (typeof window === "undefined") return;
  try {
    const next: CatalogPrefs = { ...readCatalogPrefs(), ...patch };
    window.localStorage.setItem(
      GC_CATALOG_PREFS_STORAGE_KEY,
      JSON.stringify(next),
    );
  } catch {
    // Almacenamiento no disponible: el listado funciona igual.
  }
}
