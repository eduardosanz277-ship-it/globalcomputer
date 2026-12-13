"use client";

import { trackMetaPageView } from "@/lib/analytics/meta-pixel";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * PageView del píxel de Meta en las navegaciones del App Router: el
 * snippet base dispara el PageView de la carga inicial, y este
 * componente dispara los de cada cambio de ruta posterior (sin él,
 * Meta solo vería la primera página de la sesión). No renderiza nada;
 * se monta una sola vez en cada layout raíz.
 */
export function MetaPixelTracker() {
  const pathname = usePathname();
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    trackMetaPageView();
  }, [pathname]);

  return null;
}
