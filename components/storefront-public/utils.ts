/**
 * Utilidades del árbol público cacheable `(pub)/[locale]` (proyecto de
 * caché de borde, 2026-12-12; diseño en
 * HF/proyecto_cache_borde_20261212.md).
 *
 * El segmento `[locale]` solo admite los idiomas soportados; cualquier
 * otro valor es un 404, igual que una ruta inexistente. El locale llega
 * SIEMPRE del segmento (lo fija el proxy al reescribir), nunca de
 * cookies/headers: leerlos aquí rompería el ISR.
 */
import { notFound } from "next/navigation";
import {
  SUPPORTED_LOCALES,
  type Locale,
} from "@/components/i18n/translations";

export function pubLocaleOr404(value: string): Locale {
  if ((SUPPORTED_LOCALES as string[]).includes(value)) {
    return value as Locale;
  }
  notFound();
}

/** Página de listado desde el segmento interno `page/<N>`: entero ≥ 1. */
export function pubPageOr404(value: string): number {
  if (!/^\d+$/.test(value)) notFound();
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) notFound();
  return parsed;
}

/**
 * La ruta catch-all de catálogo recibe la paginación como sufijo interno
 * `page/<N>` pegado al slug (`/catalog/<cat>/<sub>/page/2`). Las rutas
 * reales de catálogo tienen 1 o 2 segmentos, así que el sufijo solo se
 * retira cuando hay 3+ segmentos y los dos últimos son `page/<entero>`.
 */
export function splitPubCatalogSlug(segments: string[]): {
  slugPath: string[];
  page: number;
} {
  if (segments.length >= 3) {
    const last = segments[segments.length - 1];
    const prev = segments[segments.length - 2];
    if (prev === "page" && /^\d+$/.test(last)) {
      const page = Number.parseInt(last, 10);
      if (Number.isFinite(page) && page >= 1) {
        return { slugPath: segments.slice(0, -2), page };
      }
    }
  }
  return { slugPath: segments, page: 1 };
}

/**
 * Registro de query equivalente a lo que la página dinámica recibe con
 * `?page=N`: la paginación viaja como segmento interno para que las
 * páginas públicas no lean `searchParams` (que forzaría render dinámico).
 */
export function pubPageSearchParams(
  page: number,
): Record<string, string | string[] | undefined> {
  return page > 1 ? { page: String(page) } : {};
}
