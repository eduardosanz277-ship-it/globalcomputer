"use client";

import { trackMetaViewContent } from "@/lib/analytics/meta-pixel";
import { useEffect } from "react";

/**
 * Dispara el ViewContent del píxel de Meta al montar la ficha de
 * producto y cuando cambia la variante elegida (cada SKU es un
 * contenido distinto para la optimización de la campaña). No
 * renderiza nada.
 */
export function MetaViewContentTracker({
  contentId,
  contentName,
  value,
}: {
  contentId: string;
  contentName?: string;
  value?: number;
}) {
  useEffect(() => {
    trackMetaViewContent({ contentId, contentName, value });
  }, [contentId, contentName, value]);

  return null;
}
