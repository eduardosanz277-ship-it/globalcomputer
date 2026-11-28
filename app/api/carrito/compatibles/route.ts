import { NextResponse } from "next/server";
import { isNetworkActionError } from "@/lib/errors/network-action-error";
import { listAccessoryStorefrontProducts } from "@/modules/catalog/storefront-product-accessories.service";
import type { StorefrontProduct } from "@/modules/catalog/storefront-product.shared";

const MAX_SUGGESTIONS = 6;

/**
 * GET /api/carrito/compatibles?ids=uuid1,uuid2
 * Devuelve los accesorios compatibles (tabla product_accessories) de los
 * productos del carrito, excluyendo los que ya están en el carrito.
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
    const inCart = new Set(ids);
    const seen = new Set<string>();
    const products: StorefrontProduct[] = [];
    for (const id of ids) {
      const accessories = await listAccessoryStorefrontProducts(id);
      for (const accessory of accessories) {
        if (inCart.has(accessory.id) || seen.has(accessory.id)) continue;
        seen.add(accessory.id);
        products.push(accessory);
        if (products.length >= MAX_SUGGESTIONS) break;
      }
      if (products.length >= MAX_SUGGESTIONS) break;
    }
    return NextResponse.json({ products });
  } catch (error: unknown) {
    const network = isNetworkActionError(error);
    return NextResponse.json(
      {
        error: "No se pudieron cargar los productos compatibles.",
        ...(network ? { code: "NETWORK" } : {}),
      },
      { status: network ? 503 : 500 },
    );
  }
}
