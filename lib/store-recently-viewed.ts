/**
 * Historial de productos vistos por el visitante (mejora UX
 * 2026-12-14, ronda 2). Vive en localStorage como el carrito
 * (`gc-store-cart`) y el comparador (`gc-store-compare`): solo se
 * guardan ids, ningún dato de precio viaja aquí; las superficies
 * piden los datos al servidor, que resuelve el precio según el
 * nivel del visitante. Máximo 12 productos, el más reciente
 * primero: es la lista que el cliente espera al volver a una
 * ficha o al carrito tras comparar entre varias fichas.
 */
import { useEffect, useState } from "react";

export const GC_RECENTLY_VIEWED_STORAGE_KEY = "gc-store-recently-viewed";
export const GC_RECENTLY_VIEWED_CHANGED_EVENT =
  "gc-store-recently-viewed-changed";
export const GC_RECENTLY_VIEWED_MAX = 12;

export function readRecentlyViewed(): string[] {
  try {
    const raw = localStorage.getItem(GC_RECENTLY_VIEWED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const ids = parsed.filter(
      (x): x is string => typeof x === "string" && x.trim() !== "",
    );
    return [...new Set(ids)].slice(0, GC_RECENTLY_VIEWED_MAX);
  } catch {
    return [];
  }
}

function writeRecentlyViewed(ids: string[]): void {
  try {
    localStorage.setItem(
      GC_RECENTLY_VIEWED_STORAGE_KEY,
      JSON.stringify(ids.slice(0, GC_RECENTLY_VIEWED_MAX)),
    );
  } catch {
    // Almacenamiento no disponible: el historial vive solo en memoria.
  }
  window.dispatchEvent(new Event(GC_RECENTLY_VIEWED_CHANGED_EVENT));
}

/** Registra la visita a una ficha: el producto pasa al frente. */
export function recordRecentlyViewed(productId: string): void {
  if (!productId) return;
  const current = readRecentlyViewed().filter((id) => id !== productId);
  writeRecentlyViewed([productId, ...current]);
}

/** Lista reactiva del historial (se actualiza al ver otra ficha). */
export function useRecentlyViewed(): string[] {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const update = () => setIds(readRecentlyViewed());
    update();
    window.addEventListener(GC_RECENTLY_VIEWED_CHANGED_EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(GC_RECENTLY_VIEWED_CHANGED_EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return ids;
}
