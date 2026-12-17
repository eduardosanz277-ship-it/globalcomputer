import { NextResponse } from "next/server";
import { ensureStaffUserService } from "@/modules/auth/auth.service";
import { listAllStoreOrdersForStaff } from "@/modules/staff/staff-orders.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Vista total de órdenes de la tienda para el personal (solo lectura):
 * Shopify (invitados incluidos) + órdenes web, con buscador, filtros
 * por tipo de comprador y estado de pago, y paginación. Solo sesión
 * del personal; sin ella, 403 y ninguna señal pública de la vista.
 */
export async function GET(request: Request) {
  try {
    await ensureStaffUserService();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  try {
    const url = new URL(request.url);
    const pageRaw = Number(url.searchParams.get("page") ?? "1");
    const result = await listAllStoreOrdersForStaff({
      query: url.searchParams.get("q") ?? undefined,
      buyer: url.searchParams.get("buyer") ?? undefined,
      payment: url.searchParams.get("payment") ?? undefined,
      page: Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[staff/all-orders] GET", error);
    return NextResponse.json(
      { error: "No se pudieron cargar las órdenes." },
      { status: 500 },
    );
  }
}
