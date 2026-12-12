import { NextResponse } from "next/server";
import { z } from "zod";
import { getShopifyCart } from "@/lib/shopify/cart";
import { getCheckoutProvider } from "@/lib/shopify/config";

/**
 * ¿Sigue existiendo el carrito de Shopify de un checkout ya lanzado?
 *
 * Shopify borra el carrito cuando su checkout se completa y lo conserva
 * si se abandona, así que `exists: false` es la señal de compra
 * completada que usa la reconciliación del carrito local
 * (`lib/pending-checkout.ts`). Ante cualquier error se responde 502 para
 * que el cliente conserve su carrito local.
 */
const bodySchema = z.object({
  cartId: z
    .string()
    .min(1)
    .max(300)
    .regex(/^gid:\/\/shopify\/Cart\//, "Identificador de carrito no válido."),
});

export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON no válido." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Identificador de carrito no válido." },
      { status: 400 },
    );
  }

  // Con Stripe el retorno ya limpia el carrito en /cart/success: nunca se
  // debe interpretar un id ajeno como compra completada.
  if (getCheckoutProvider() !== "shopify") {
    return NextResponse.json({ exists: true });
  }

  try {
    const cart = await getShopifyCart(parsed.data.cartId);
    return NextResponse.json({ exists: cart !== null });
  } catch (e) {
    console.error("[checkout/cart-status]", e);
    return NextResponse.json(
      { error: "No se pudo comprobar el carrito." },
      { status: 502 },
    );
  }
}
