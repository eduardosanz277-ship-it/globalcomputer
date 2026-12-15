import { NextResponse } from "next/server";
import { isNetworkActionError } from "@/lib/errors/network-action-error";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import { GC_COMPARE_MAX } from "@/lib/store-compare-shared";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { getStorefrontCompareProducts } from "@/modules/catalog/storefront-products.service";

/**
 * GET /api/comparar/productos?ids=uuid1,uuid2
 * Devuelve los productos marcados para comparar (máximo 4) con la ficha
 * técnica y el precio YA resuelto según el nivel del visitante: el
 * precio del otro nivel nunca sale en la respuesta.
 */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const raw = searchParams.get("ids") ?? "";
  // La lista vive en localStorage del cliente: un id corrupto o de un
  // formato viejo hacía fallar la consulta (uuid inválido en Postgres)
  // y la comparación entera devolvía 500 (auditoría UX 2026-12-14).
  // Se descartan los ids que no son UUID y se sigue con los válidos.
  const ids = [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => UUID_RE.test(s)),
    ),
  ].slice(0, GC_COMPARE_MAX);
  if (ids.length === 0) {
    return NextResponse.json({ products: [] });
  }
  try {
    const user = await getCurrentUserService();
    const priceTier = resolveStorefrontPriceTier(user?.role);
    const products = await getStorefrontCompareProducts(ids, priceTier);
    return NextResponse.json({ products });
  } catch (error: unknown) {
    const network = isNetworkActionError(error);
    return NextResponse.json(
      {
        error: "No se pudieron cargar los productos de la comparación.",
        ...(network ? { code: "NETWORK" } : {}),
      },
      { status: network ? 503 : 500 },
    );
  }
}
