"use client";

import type { SessionUser } from "@/modules/auth/auth.types";
import type { NavigationData } from "@/modules/navigation/navigation.types";
import { usePathname } from "next/navigation";
import { SiteHeader } from "./SiteHeader";

/**
 * Rutas donde no se muestra el header comercial (búsqueda, carrito, menú
 * público, etc.): autenticación, registro, panel admin y área de cuenta.
 */
function shouldShowMarketingHeader(pathname: string | null): boolean {
  if (!pathname) return true;
  if (pathname.startsWith("/admin")) return false;
  if (pathname.startsWith("/profile")) return false;
  if (pathname.startsWith("/login")) return false;
  if (pathname.startsWith("/register")) return false;
  return true;
}

type Props = {
  user: SessionUser | null;
  /** Datos de navegación resueltos en el servidor (layout): los menús nacen
   *  completos en el HTML, sin esperar un fetch en cliente. */
  initialNavData?: NavigationData | null;
  /** Árbol público cacheable `(pub)`: buscador sin `useSearchParams()`. */
  staticSearch?: boolean;
};

export function ConditionalSiteHeader({
  user,
  initialNavData,
  staticSearch,
}: Props) {
  const pathname = usePathname();
  if (!shouldShowMarketingHeader(pathname)) return null;
  return (
    <SiteHeader
      user={user}
      initialNavData={initialNavData}
      staticSearch={staticSearch}
    />
  );
}
