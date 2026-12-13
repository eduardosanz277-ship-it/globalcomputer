import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { findStorefrontVariantBySku } from "@/modules/catalog/storefront-product.shared";
import { getStorefrontProductsByIds } from "@/modules/catalog/storefront-products.service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  orderId: z.string().uuid(),
});

export type ReorderLine = {
  productId: string;
  name: string;
  sku: string | null;
  qty: number;
  variantSku?: string;
  variantOptions?: Record<string, string>;
};

export type ReorderUnavailable = {
  name: string;
  sku: string | null;
  reason: "discontinued" | "variant_unavailable" | "unknown";
};

/**
 * «Volver a pedir»: valida las líneas de un pedido pasado contra el
 * catálogo VIVO y devuelve las que pueden reconstruir el carrito, con sus
 * cantidades originales. Los precios NO viajan aquí: al añadirlas, el
 * carrito resuelve el precio actual de cada producto. Lo que ya no existe
 * (producto inactivo o configuración desaparecida) vuelve como no
 * disponible, con su motivo, para avisar en pantalla.
 */
export async function POST(req: Request) {
  const user = await getCurrentUserService();
  if (!user) {
    return NextResponse.json(
      { error: "Inicia sesión para volver a pedir." },
      { status: 401 },
    );
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos no válidos para la recompra." },
      { status: 400 },
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data: order, error } = await supabase
    .from("store_orders")
    .select(
      "id, order_number, store_order_items ( product_id, product_name, product_sku, quantity )",
    )
    .eq("id", parsed.data.orderId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("profile/orders/reorder:", error);
    return NextResponse.json(
      { error: "No se pudo leer el pedido." },
      { status: 500 },
    );
  }
  if (!order) {
    return NextResponse.json(
      { error: "Pedido no encontrado." },
      { status: 404 },
    );
  }

  const items = (order.store_order_items ?? []) as Array<{
    product_id: string | null;
    product_name: string;
    product_sku: string | null;
    quantity: number;
  }>;

  const productIds = [
    ...new Set(items.map((i) => i.product_id).filter(Boolean)),
  ] as string[];
  const products = await getStorefrontProductsByIds(productIds);
  const productsById = Object.fromEntries(products.map((p) => [p.id, p]));

  const lines: ReorderLine[] = [];
  const unavailable: ReorderUnavailable[] = [];

  for (const item of items) {
    const name = item.product_name;
    const sku = item.product_sku?.trim() || null;
    if (!item.product_id) {
      unavailable.push({ name, sku, reason: "unknown" });
      continue;
    }
    const product = productsById[item.product_id];
    if (!product) {
      unavailable.push({ name, sku, reason: "discontinued" });
      continue;
    }
    const qty = Math.max(1, Math.floor(item.quantity) || 1);
    const hasVariants = Boolean(product.variants?.length);
    if (hasVariants && sku !== product.sku) {
      // La línea original era una configuración: solo se reconstruye si la
      // variante exacta sigue existiendo; sustituirla por otra en silencio
      // cambiaría lo que el cliente compró.
      const variant = findStorefrontVariantBySku(product.variants, sku);
      if (!variant) {
        unavailable.push({ name, sku, reason: "variant_unavailable" });
        continue;
      }
      lines.push({
        productId: product.id,
        name,
        sku: variant.sku,
        qty,
        variantSku: variant.sku,
        variantOptions: variant.option_values,
      });
      continue;
    }
    lines.push({ productId: product.id, name, sku: product.sku, qty });
  }

  return NextResponse.json({
    orderNumber:
      String(order.order_number ?? "").trim() || String(order.id).slice(0, 8),
    lines,
    unavailable,
  });
}
