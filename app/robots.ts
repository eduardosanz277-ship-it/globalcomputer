import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";

/**
 * robots.txt (auditoría SEO 2026-12-09): el catálogo público se rastrea
 * sin restricciones, pero las rutas internas, de cuenta, de compra y la
 * API quedan fuera del rastreo para no desperdiciar presupuesto de
 * rastreo ni indexar pantallas sin valor de búsqueda.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/admin/",
        "/auth/",
        "/cart",
        "/checkout",
        "/dashboard",
        "/login",
        "/register",
        "/profile",
        "/order-lookup",
        "/leave-review",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
