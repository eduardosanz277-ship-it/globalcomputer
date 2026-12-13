import { NextResponse } from "next/server";
import { isNetworkActionError } from "@/lib/errors/network-action-error";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import { toPublicStorefrontProductList } from "@/lib/storefront-public";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { getStorefrontProductsByIds } from "@/modules/catalog/storefront-products.service";

/**
 * GET /api/carrito/productos?ids=uuid1,uuid2
 * Devuelve los productos activos para hidratar el carrito (localStorage).
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const raw = searchParams.get("ids") ?? "";
  const ids = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0) {
    return NextResponse.json({ products: [] });
  }
  if (ids.length > 100) {
    return NextResponse.json({ error: "Demasiados ids" }, { status: 400 });
  }
  try {
    const products = await getStorefrontProductsByIds(ids);
    // Regla de Jose (auditoría 2026-12-13): el precio de compañía solo lo
    // recibe una cuenta de compañía aprobada con sesión; al resto la fila
    // viaja con el campo igualado al precio público.
    const user = await getCurrentUserService();
    const visible =
      resolveStorefrontPriceTier(user?.role) === "business"
        ? products
        : toPublicStorefrontProductList(products);
    return NextResponse.json({ products: visible });
  } catch (error: unknown) {
    const network = isNetworkActionError(error);
    return NextResponse.json(
      {
        error: "No se pudieron cargar los productos del carrito.",
        ...(network ? { code: "NETWORK" } : {}),
      },
      { status: network ? 503 : 500 },
    );
  }
}
