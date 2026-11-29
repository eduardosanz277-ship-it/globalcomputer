"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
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
 */
export function ScrollToTopOnPathname() {
  const pathname = usePathname();
  const isFirstSyncRef = useRef(true);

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
    isFirstSyncRef.current = false;

    if (wasPopNavigation) return;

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
  }, [pathname]);

  return null;
}
