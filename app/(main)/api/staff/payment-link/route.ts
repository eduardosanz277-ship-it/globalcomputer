import { NextResponse } from "next/server";
import { z } from "zod";
import { isSameOriginFormRequest } from "@/lib/http/same-origin";
import type { GcCartItem } from "@/lib/store-cart";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { CheckoutSessionError } from "@/modules/commerce/stripe-checkout.service";
import {
  createStaffPaymentLinkOrder,
  StaffServiceError,
} from "@/modules/staff/staff.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const bodySchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        qty: z.number().int().min(1).max(999),
        variantSku: z.string().min(1).max(160).optional(),
        variantOptions: z.record(z.string(), z.string()).optional(),
      }),
    )
    .min(1)
    .max(100),
  locale: z.enum(["es", "en"]).optional().default("es"),
});

/**
 * Enlace de pago de una orden creada por el personal para el cliente
 * en cuyo nombre actúa: exige sesión en modo «actuando por» (la sesión
 * efectiva es la del cliente y trae el empleado en `actingAs`). Crea
 * el draft order de Shopify a los precios del cliente y registra la
 * orden en su cuenta. El mismo borrador sirve para cobrar por
 * teléfono desde la pantalla de pago de Shopify.
 */
export async function POST(req: Request) {
  if (!isSameOriginFormRequest(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const session = await getCurrentUserService();
  if (!session?.actingAs) {
    return NextResponse.json(
      { error: "Solo el personal actuando por un cliente puede crear este enlace." },
      { status: 403 },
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

  try {
    const result = await createStaffPaymentLinkOrder({
      client: session,
      staffId: session.actingAs.staffId,
      items,
      locale: parsed.data.locale,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof StaffServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    if (error instanceof CheckoutSessionError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("[staff/payment-link] POST", error);
    return NextResponse.json(
      { error: "No se pudo crear el enlace de pago." },
      { status: 500 },
    );
  }
}
