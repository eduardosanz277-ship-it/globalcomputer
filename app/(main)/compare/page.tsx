import type { Metadata } from "next";
import { StorefrontComparePage } from "@/components/store/StorefrontComparePage";
import { getServerLocale } from "@/lib/i18n/server-locale";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  if (locale === "en") {
    return {
      title: "Product comparison",
      description:
        "Compare products side by side: price, availability and real specifications.",
      alternates: { canonical: "/compare" },
    };
  }
  return {
    title: "Comparación de productos",
    description:
      "Compara productos lado a lado: precio, disponibilidad y especificaciones reales.",
    alternates: { canonical: "/compare" },
  };
}

/**
 * Vista de comparación del comparador (mejora 2026-12-12). Vive en el
 * árbol dinámico como los filtros: la selección del cliente está en su
 * navegador y los datos se piden a /api/comparar/productos, que
 * resuelve el precio según su nivel.
 */
export default function ComparePage() {
  return <StorefrontComparePage />;
}
