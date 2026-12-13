"use client";

import { captureUtmAttributionFromUrl } from "@/lib/analytics/utm";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Captura los UTM de la URL al aterrizar (y en cada cambio de ruta, por
 * si la visita entra directa a una página con UTM) y los deja en
 * sessionStorage para que el formulario de servicios/estimados los
 * adjunte a su envío al CRM. No renderiza nada ni toca el diseño; se
 * monta una sola vez en cada layout raíz.
 */
export function UtmAttributionCapture() {
  const pathname = usePathname();

  useEffect(() => {
    captureUtmAttributionFromUrl();
  }, [pathname]);

  return null;
}
