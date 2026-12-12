/**
 * Constantes del comparador de productos (mejora 2026-12-12),
 * compartidas entre el cliente (lib/store-compare) y el servidor (la
 * ruta /api/comparar/productos): viven aparte para que el servidor no
 * importe el módulo con hooks de React.
 */
export const GC_COMPARE_STORAGE_KEY = "gc-store-compare";
export const GC_COMPARE_CHANGED_EVENT = "gc-store-compare-changed";
export const GC_COMPARE_MAX = 4;
