"use client";

import { measureOpenAiPhoneClick } from "@/lib/analytics/openai-pixel";
import { useEffect } from "react";

/**
 * Delegación global de clics para el píxel de OpenAI Ads: cualquier clic
 * en un enlace `tel:` de cualquier página (header, pie, fichas, servicios)
 * dispara el evento personalizado «phoneclick». No renderiza nada ni toca
 * el diseño; se monta una sola vez en cada layout raíz.
 */
export function OpenAiConversionTracker() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest('a[href^="tel:"]');
      if (link) {
        measureOpenAiPhoneClick();
      }
    };
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  return null;
}
