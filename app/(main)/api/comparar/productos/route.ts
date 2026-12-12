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
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const raw = searchParams.get("ids") ?? "";
  const ids = [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))].slice(
    0,
    GC_COMPARE_MAX,
  );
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
