import { Inter } from "next/font/google";

/**
 * Inter para bloques de marketing / tienda.
 * IMPORTANTE: la petición a Google Fonts debe ser IDÉNTICA a la de
 * app/layout.tsx (subsets latin, sin pesos explícitos = fuente variable,
 * display swap). Con Turbopack (Next 16), dos configuraciones distintas
 * de la misma familia rompen el build en Vercel con
 * "next/font/google queries have exactly one entry" (visto 2026-11-28).
 * No agregar weight/style aquí sin replicarlo en layout.tsx.
 */
export const inter = Inter({
  subsets: ["latin"],
  display: "swap",
});
