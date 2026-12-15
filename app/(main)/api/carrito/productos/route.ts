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
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const raw = searchParams.get("ids") ?? "";
  // El carrito vive en localStorage: un id corrupto o de un formato
  // viejo rompía la hidratación entera del carrito con un 500 (uuid
  // inválido en Postgres; auditoría UX 2026-12-14). Se descartan los
  // ids que no son UUID y se hidratan los válidos.
  const ids = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => UUID_RE.test(s));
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
