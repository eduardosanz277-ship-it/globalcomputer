import { NextResponse } from "next/server";
import { z } from "zod";
import {
  cancelOwnPickupOrder,
  SiteOrderError,
} from "@/modules/commerce/store-orders.service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  orderId: z.string().uuid(),
});

/**
 * Cancelación de una orden «Recoger en tienda» pendiente por su propio
 * dueño (revisión UX 2026-12-15). La propiedad, la marca de recogida y
 * el estado pendiente los exige `cancelOwnPickupOrder`.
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
      { error: "Datos no válidos para cancelar la orden." },
      { status: 400 },
    );
  }
  try {
    await cancelOwnPickupOrder(parsed.data.orderId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof SiteOrderError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("site-orders/pickup/cancel POST:", error);
    return NextResponse.json(
      { error: "No se pudo cancelar la orden." },
      { status: 500 },
    );
  }
}
