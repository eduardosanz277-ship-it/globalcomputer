/**
 * Selección del comparador de productos (mejora 2026-12-12).
 *
 * Vive en localStorage como el carrito (`gc-store-cart`): el cliente
 * marca productos desde cualquier listado y la vista `/compare` los lee.
 * Máximo 4 productos. Solo ids, ningún dato de precio viaja aquí: la
 * vista pide los datos al servidor, que resuelve el precio según el
 * nivel del visitante.
 */
import { useEffect, useState } from "react";
import {
  GC_COMPARE_CHANGED_EVENT,
  GC_COMPARE_MAX,
  GC_COMPARE_STORAGE_KEY,
} from "@/lib/store-compare-shared";

export {
  GC_COMPARE_CHANGED_EVENT,
  GC_COMPARE_MAX,
  GC_COMPARE_STORAGE_KEY,
};

export function readCompareSelection(): string[] {
  try {
    const raw = localStorage.getItem(GC_COMPARE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const ids = parsed.filter(
      (x): x is string => typeof x === "string" && x.trim() !== "",
    );
    return [...new Set(ids)].slice(0, GC_COMPARE_MAX);
  } catch {
    return [];
  }
}

function writeCompareSelection(ids: string[]): void {
  try {
    localStorage.setItem(
      GC_COMPARE_STORAGE_KEY,
      JSON.stringify(ids.slice(0, GC_COMPARE_MAX)),
    );
  } catch {
    // Almacenamiento no disponible: la selección vive solo en memoria.
  }
  window.dispatchEvent(new Event(GC_COMPARE_CHANGED_EVENT));
}

/** Alterna un producto en la selección. Devuelve la selección resultante. */
export function toggleCompareProduct(productId: string): string[] {
  const current = readCompareSelection();
  if (current.includes(productId)) {
    const next = current.filter((id) => id !== productId);
    writeCompareSelection(next);
    return next;
  }
  if (current.length >= GC_COMPARE_MAX) return current;
  const next = [...current, productId];
  writeCompareSelection(next);
  return next;
}

export function removeCompareProduct(productId: string): string[] {
  const next = readCompareSelection().filter((id) => id !== productId);
  writeCompareSelection(next);
  return next;
}

export function clearCompareSelection(): void {
  writeCompareSelection([]);
}

/** Selección viva: se hidrata en el cliente y sigue cambios y otras pestañas. */
export function useCompareSelection(): string[] {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const sync = () => setIds(readCompareSelection());
    sync();
    window.addEventListener(GC_COMPARE_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(GC_COMPARE_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return ids;
}
