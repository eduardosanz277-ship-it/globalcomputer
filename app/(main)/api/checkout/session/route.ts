import { NextResponse } from "next/server";
import { z } from "zod";
import { formatServerErrorMessage } from "@/lib/errors/format-server-error";
import { isNetworkActionError } from "@/lib/errors/network-action-error";
import type { GcCartItem } from "@/lib/store-cart";
import { getCheckoutProvider } from "@/lib/shopify/config";
import { createShopifyCheckoutSession } from "@/modules/commerce/shopify-checkout.service";
import { resolveBusinessDraftCheckout } from "@/modules/commerce/shopify-draft-checkout.service";
import {
  CheckoutSessionError,
  createHostedCheckoutSession,
} from "@/modules/commerce/stripe-checkout.service";

const bodySchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        qty: z.number().int().min(1).max(999),
        // Variante elegida en productos configurables (kits): su SKU es el
        // que se resuelve contra Shopify. Ausente = producto simple.
        variantSku: z.string().min(1).max(160).optional(),
        variantOptions: z.record(z.string(), z.string()).optional(),
      }),
    )
    .min(1)
    .max(100),
  locale: z.enum(["es", "en"]),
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
      { error: "Datos del carrito no válidos." },
      { status: 400 },
    );
  }

  const items: GcCartItem[] = parsed.data.items.map((i) => ({
    productId: i.productId,
    qty: i.qty,
    ...(i.variantSku ? { variantSku: i.variantSku } : {}),
    ...(i.variantOptions ? { variantOptions: i.variantOptions } : {}),
  }));

  const locale = parsed.data.locale;

  try {
    console.info("[checkout/session] locale recibido del cliente", { locale });
    /**
     * Interruptor de proveedor: por defecto Stripe (comportamiento histórico).
     * Con CHECKOUT_PROVIDER=shopify, la sesión la crea Shopify y la respuesta
     * conserva la misma forma `{ url }` para el cliente.
     */
    const provider = getCheckoutProvider();
    console.info("[checkout/session] proveedor de checkout", { provider });
    /**
     * Con Shopify, una compañía aprobada paga por draft order (precio
     * exacto de compañía + envío del motor web) SOLO si el interruptor de
     * esa vía está activo; `resolveBusinessDraftCheckout` devuelve null
     * en cualquier otro caso y la sesión sigue siendo el carrito de
     * Storefront de siempre. Ver modules/commerce/shopify-draft-checkout.service.ts.
     */
    const session =
      provider === "shopify"
        ? ((await resolveBusinessDraftCheckout(items, locale)) ??
          (await createShopifyCheckoutSession(items, locale)))
        : await createHostedCheckoutSession(items, locale);
    const cartId = "cartId" in session ? session.cartId : undefined;
    // Con Shopify el cliente vuelve desde el dominio de Shopify sin pasar
    // por /cart/success: el cartId permite reconciliar el carrito local al
    // regresar (ver lib/pending-checkout.ts).
    return NextResponse.json({ url: session.url, ...(cartId ? { cartId } : {}) });
  } catch (e) {
    if (e instanceof CheckoutSessionError) {
      return NextResponse.json(
        { error: e.message },
        { status: e.statusCode },
      );
    }
    console.error("[checkout/session]", e);
    const network = isNetworkActionError(e);
    return NextResponse.json(
      {
        error: formatServerErrorMessage(e, locale),
        ...(network ? { code: "NETWORK" as const } : {}),
      },
      { status: network ? 503 : 500 },
    );
  }
}
