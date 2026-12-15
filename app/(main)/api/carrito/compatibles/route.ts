import { NextResponse } from "next/server";
import { isNetworkActionError } from "@/lib/errors/network-action-error";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import { toPublicStorefrontProductList } from "@/lib/storefront-public";
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { listAccessoryStorefrontProducts } from "@/modules/catalog/storefront-product-accessories.service";
import {
  getStorefrontProductsByIds,
  mapStorefrontProductRow,
  STOREFRONT_PRODUCT_SELECT,
  type StorefrontProduct,
} from "@/modules/catalog/storefront-products.service";

const MAX_SUGGESTIONS = 6;

/**
 * GET /api/carrito/compatibles?ids=uuid1,uuid2
 * Sugerencias bajo el carrito, en este orden (orden de Jose, 2026-12-01):
 * 1. Los realmente compatibles con los productos del carrito
 *    (tabla product_accessories, compatibilidad documentada).
 * 2. Si quedan huecos, productos de la misma categoría (misma marca y
 *    tipo) de los productos del carrito.
 * Sin duplicados y excluyendo lo que ya está en el carrito.
 */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const raw = searchParams.get("ids") ?? "";
  // Mismo blindaje que /api/carrito/productos: ids que no son UUID se
  // descartan en vez de romper la consulta con un 500 (auditoría UX
  // 2026-12-14).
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
    const inCart = new Set(ids);
    const seen = new Set<string>();
    const products: StorefrontProduct[] = [];
    const push = (product: StorefrontProduct) => {
      if (inCart.has(product.id) || seen.has(product.id)) return;
      seen.add(product.id);
      products.push(product);
    };

    // 1. Compatibles documentados de cada producto del carrito.
    for (const id of ids) {
      const accessories = await listAccessoryStorefrontProducts(id);
      for (const accessory of accessories) {
        push(accessory);
        if (products.length >= MAX_SUGGESTIONS) break;
      }
      if (products.length >= MAX_SUGGESTIONS) break;
    }

    // 2. Relleno con la misma categoría (marca + tipo) de lo que lleva.
    if (products.length < MAX_SUGGESTIONS) {
      const cartProducts = await getStorefrontProductsByIds(ids);
      const byId = new Map(cartProducts.map((p) => [p.id, p]));
      const supabase = await getCatalogSupabase();
      for (const id of ids) {
        if (products.length >= MAX_SUGGESTIONS) break;
        const base = byId.get(id);
        if (!base) continue;
        let query = supabase
          .from("products")
          .select(STOREFRONT_PRODUCT_SELECT)
          .eq("active", true)
          .eq("brand_id", base.brand_id);
        if (base.brand_type_id) {
          query = query.eq("brand_type_id", base.brand_type_id);
        } else if (base.category_id) {
          query = query.eq("category_id", base.category_id);
        }
        const { data, error } = await query.order("name").limit(32);
        if (error || !data?.length) continue;
        for (const row of data) {
          push(
            mapStorefrontProductRow(row as unknown as Record<string, unknown>),
          );
          if (products.length >= MAX_SUGGESTIONS) break;
        }
      }
    }

    // Regla de Jose (auditoría 2026-12-13): el precio de compañía solo lo
    // recibe una cuenta de compañía aprobada con sesión; al resto las
    // sugerencias viajan con el campo igualado al precio público.
    const user = await getCurrentUserService();
    const visible =
      resolveStorefrontPriceTier(user?.role) === "business"
        ? products.slice(0, MAX_SUGGESTIONS)
        : toPublicStorefrontProductList(products.slice(0, MAX_SUGGESTIONS));
    return NextResponse.json({ products: visible });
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
