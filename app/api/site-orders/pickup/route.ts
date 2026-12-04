import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerLocale } from "@/lib/i18n/server-locale";
import {
  createPickupOrder,
  SiteOrderError,
} from "@/modules/commerce/store-orders.service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        qty: z.number().int().min(1).max(999),
      }),
    )
    .min(1),
  locale: z.enum(["es", "en"]).optional(),
  name: z.string().min(1).max(160).optional(),
  email: z.string().email().optional(),
});

/**
 * Orden «Recoger en tienda» de cuentas de compañía: se envía sin pagar,
 * queda pendiente de confirmación y se recoge en la tienda de Miami.
 * Solo sesión de compañía aprobada (lo exige `createPickupOrder`).
 */
export async function POST(req: Request) {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos no válidos para crear la orden de recogida." },
      { status: 400 },
    );
  }

  try {
    const locale = parsed.data.locale ?? (await getServerLocale());
    const order = await createPickupOrder({
      items: parsed.data.items,
      locale,
      name: parsed.data.name,
      email: parsed.data.email,
    });
    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    if (error instanceof SiteOrderError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("site-orders/pickup POST:", error);
    return NextResponse.json(
      { error: "No se pudo crear la orden de recogida." },
      { status: 500 },
    );
  }
}
