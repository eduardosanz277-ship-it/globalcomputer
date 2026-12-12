"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useRef } from "react";
import {
  consumePopNavigation,
  currentHistoryHref,
  initPopNavigationTracking,
  syncHistoryTrail,
} from "@/lib/history-trail";
import {
  parseHomeSectionId,
  smoothScrollToHomeSection,
} from "@/lib/home-section-scroll";

/**
 * Rutas de listado de productos (catálogo, resultados de búsqueda, marcas).
 * En navegaciones NUEVAS arrancan arriba, como en todo el sitio. Al VOLVER
 * con el historial rige la orden de Jose del 2026-12-12, que sustituye a la
 * del 2026-12-01: la vista del listado se restaura donde estaba (mismo
 * producto visible, misma posición), para seguir deslizando sin
 * atrasarse; la restauración explícita vive en `StorefrontProductCatalog`
 * con el respaldo de `lib/listing-scroll`.
 */
function isProductListingPathname(pathname: string): boolean {
  return (
    pathname === "/products" ||
    pathname.startsWith("/products/") ||
    pathname.startsWith("/brands/") ||
    pathname.startsWith("/catalog/")
  );
}

/**
 * En navegaciones SPA, Next a veces mantiene el scroll del documento anterior.
 * Fuerza el inicio de página al cambiar de ruta (p. ej. home → /brands/...).
 * Si la ruta es el home con ancla de sección, hace scroll suave como el botón flotante.
 *
 * En navegaciones «pop» (atrás/adelante del navegador o `router.back()`) NO
 * se fuerza el inicio: el navegador y Next restauran la posición de scroll
 * de la página anterior, y forzar arriba era lo que devolvía al usuario
 * «al inicio» al salir de una ficha. Esto incluye los listados de
 * productos desde el 2026-12-12 (orden de Jose que sustituye a su
 * excepción del 2026-12-01, que forzaba el inicio también en «pop» y era
 * exactamente el salto «al inicio del catálogo» que reportó): en los
 * listados, `StorefrontProductCatalog` refuerza la restauración con la
 * posición y el producto ancla que guarda en `lib/listing-scroll`.
 * La señal de «pop» va atada al destino exacto de la travesía
 * (`consumePopNavigation(href)`): una travesía sin cambio de ruta (entre
 * estados del mismo listado o entre secciones del home) no puede filtrarse
 * a la siguiente navegación nueva y dejarla sin forzar el inicio, que era
 * lo que hacía que algunas fichas abrieran con el scroll anterior (al
 * final de la página).
 * El mismo efecto mantiene el rastro de historial de la pestaña
 * (`lib/history-trail`) con el que los botones «Volver» deciden si pueden
 * usar el historial real sin salir del sitio.
 *
 * El efecto corre también en cambios de SOLO query (paginación y filtros
 * del catálogo, búsqueda): el rastro tiene que registrarlos para no quedar
 * desfasado de la URL real (un `replace` de filtros sustituye la entrada
 * actual; un push con query, como el de paginación, apila), pero el scroll
 * NO se toca en ese caso, igual que no se tocaba cuando esos cambios no
 * disparaban ningún efecto. Única excepción en listados: si cambia el
 * término de búsqueda (`q`), es una búsqueda nueva y la vista sube al
 * inicio; filtros y paginación conservan su propio manejo de scroll.
 */
function ScrollToTopOnPathnameInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isFirstSyncRef = useRef(true);
  const prevPathnameRef = useRef<string | null>(null);
  const prevQueryRef = useRef<string | null>(null);

  useEffect(() => {
    initPopNavigationTracking();
  }, []);

  useLayoutEffect(() => {
    const href = currentHistoryHref();
    const wasPopNavigation = consumePopNavigation(href);
    syncHistoryTrail(
      href,
      wasPopNavigation ? "pop" : isFirstSyncRef.current ? "init" : "push",
    );
    const isFirstSync = isFirstSyncRef.current;
    isFirstSyncRef.current = false;
    const pathnameChanged = prevPathnameRef.current !== pathname;
    prevPathnameRef.current = pathname;
    const currentQuery = searchParams.get("q");
    const queryChanged = prevQueryRef.current !== currentQuery;
    prevQueryRef.current = currentQuery;

    const listingDestination = isProductListingPathname(pathname);

    /**
     * «Pop» a cualquier destino, listados incluidos: manda la
     * restauración de posición (la nativa de Next y, en los listados, la
     * explícita del catálogo). Forzar el inicio aquí era el defecto del
     * reporte de Jose del 2026-12-12.
     */
    if (wasPopNavigation) return;

    /**
     * Cambio de solo query (misma ruta, sin «pop»): el rastro ya quedó
     * sincronizado arriba y el scroll se queda donde está — la paginación
     * decide su propio scroll en su componente y los filtros usan
     * `scroll: false`. Solo una búsqueda nueva (`q` distinto) dentro de un
     * listado fuerza el inicio.
     */
    if (!isFirstSync && !pathnameChanged && !wasPopNavigation) {
      if (!(listingDestination && queryChanged)) return;
    }

    const sectionId = parseHomeSectionId(window.location.hash);
    const shouldSmoothHomeSection = pathname === "/" && sectionId != null;

    window.scrollTo({ top: 0, left: 0, behavior: "auto" });

    if (shouldSmoothHomeSection && sectionId) {
      let cancelled = false;
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (!cancelled) smoothScrollToHomeSection(sectionId);
        });
      });
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(raf);
      };
    }

    if (pathnameChanged) {
      /**
       * Reafirmación del inicio en el siguiente par de frames para todo
       * cambio de ruta NUEVO que fuerza el inicio: Next o el navegador
       * pueden reaplicar la posición de scroll de la página anterior
       * DESPUÉS de este efecto de layout (con contenido en streaming la
       * reaplicación llega tras el primer pintado), y con un solo
       * `scrollTo` la ficha de producto abría heredando el scroll del
       * listado, a menudo por el pie de página (reporte de Jose,
       * 2026-12-05). Las travesías «pop» ya salieron arriba: su
       * restauración no se toca.
       */
      let cancelled = false;
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (!cancelled) {
            window.scrollTo({ top: 0, left: 0, behavior: "auto" });
          }
        });
      });
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(raf);
      };
    }

    return undefined;
  }, [pathname, searchParams]);

  return null;
}

export function ScrollToTopOnPathname() {
  /**
   * `useSearchParams` exige frontera de Suspense para no forzar la salida
   * del renderizado estático de las páginas que comparten el layout raíz.
   */
  return (
    <Suspense fallback={null}>
      <ScrollToTopOnPathnameInner />
    </Suspense>
  );
}
