import { NextResponse } from "next/server";
import { ensureStaffUserService } from "@/modules/auth/auth.service";
import { listStaffCreatedOrders } from "@/modules/staff/staff.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Auditoría: órdenes creadas por el personal, con empleado y cliente. */
export async function GET() {
  try {
    await ensureStaffUserService();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  try {
    const orders = await listStaffCreatedOrders();
    return NextResponse.json({ orders });
  } catch (error) {
    console.error("[staff/orders] GET", error);
    return NextResponse.json(
      { error: "No se pudo cargar la auditoría de órdenes." },
      { status: 500 },
    );
  }
}
