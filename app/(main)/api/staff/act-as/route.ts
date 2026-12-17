import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSameOriginFormRequest } from "@/lib/http/same-origin";
import {
  formatActAsCookieValue,
  STAFF_ACT_AS_COOKIE,
} from "@/lib/staff-act-as";
import { ensureStaffUserService } from "@/modules/auth/auth.service";
import {
  assertActAsTarget,
  StaffServiceError,
} from "@/modules/staff/staff.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const bodySchema = z.object({ userId: z.string().uuid() });

/**
 * Entrar a la cuenta de un cliente (modo «actuando por el cliente»).
 * Solo sesión del personal ya verificada; el destino solo puede ser
 * una cuenta de cliente (empresa o final). La cookie ata el destino al
 * empleado concreto y la sesión efectiva pasa a ser la del cliente.
 */
export async function POST(req: Request) {
  if (!isSameOriginFormRequest(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  let staff;
  try {
    staff = await ensureStaffUserService();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos no válidos." }, { status: 400 });
  }

  try {
    const target = await assertActAsTarget(parsed.data.userId);
    const jar = await cookies();
    jar.set(STAFF_ACT_AS_COOKIE, formatActAsCookieValue(target.id, staff.id), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 8,
    });
    return NextResponse.json({ ok: true, client: target });
  } catch (error) {
    if (error instanceof StaffServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("[staff/act-as] POST", error);
    return NextResponse.json(
      { error: "No se pudo entrar a la cuenta del cliente." },
      { status: 500 },
    );
  }
}

/** Salir del modo «actuando por el cliente». */
export async function DELETE(req: Request) {
  if (!isSameOriginFormRequest(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    await ensureStaffUserService();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  const jar = await cookies();
  jar.set(STAFF_ACT_AS_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return NextResponse.json({ ok: true });
}
