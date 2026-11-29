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
 * En navegaciones SPA, Next a veces mantiene el scroll del documento anterior.
 * Fuerza el inicio de página al cambiar de ruta (p. ej. home → /brands/...).
 * Si la ruta es el home con ancla de sección, hace scroll suave como el botón flotante.
 *
 * En navegaciones «pop» (atrás/adelante del navegador o `router.back()`) NO
 * se fuerza el inicio: el navegador y Next restauran la posición de scroll
 * de la página anterior (listado con su página y su scroll), y forzar arriba
 * era lo que devolvía al usuario «al inicio» al salir de una ficha.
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
 * disparaban ningún efecto.
 */
function ScrollToTopOnPathnameInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isFirstSyncRef = useRef(true);
  const prevPathnameRef = useRef<string | null>(null);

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

    if (wasPopNavigation) return;

    /**
     * Cambio de solo query (misma ruta): el rastro ya quedó sincronizado
     * arriba y el scroll se queda donde está — la paginación decide su
     * propio scroll en su componente y los filtros usan `scroll: false`.
     */
    if (!isFirstSync && !pathnameChanged) return;

    const sectionId = parseHomeSectionId(window.location.hash);
    const shouldSmoothHomeSection = pathname === "/" && sectionId != null;

    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    if (!shouldSmoothHomeSection || !sectionId) return;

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
