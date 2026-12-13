/**
 * Resultado de una recompra («Volver a pedir») que viaja de la cuenta al
 * carrito por sessionStorage: al terminar la reconstrucción, el cliente
 * aterriza en /cart y un aviso le dice qué entró (con precios actuales, que
 * resuelve el propio carrito) y qué no pudo añadirse, con el motivo.
 */

export const GC_REORDER_RESULT_KEY = "gc-reorder-result";

export type ReorderMissingReason =
  | "discontinued"
  | "variant_unavailable"
  | "unknown"
  | "failed";

export type ReorderResult = {
  orderNumber: string;
  added: Array<{
    name: string;
    qty: number;
    requestedQty: number;
  }>;
  missing: Array<{
    name: string;
    reason: ReorderMissingReason;
  }>;
};

export function saveReorderResult(result: ReorderResult): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(GC_REORDER_RESULT_KEY, JSON.stringify(result));
  } catch {
    // Sin almacenamiento de sesión el aviso simplemente no se muestra.
  }
}

/** Lee y consume el resultado guardado (se muestra una sola vez). */
export function takeReorderResult(): ReorderResult | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(GC_REORDER_RESULT_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(GC_REORDER_RESULT_KEY);
    const parsed = JSON.parse(raw) as ReorderResult;
    if (
      !parsed ||
      typeof parsed.orderNumber !== "string" ||
      !Array.isArray(parsed.added) ||
      !Array.isArray(parsed.missing)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
