import { NextResponse } from "next/server";
import { z } from "zod";
import { isSameOriginFormRequest } from "@/lib/http/same-origin";
import {
  ensureStaffUserService,
  registerBusinessService,
} from "@/modules/auth/auth.service";
import { listPendingBusinessAccounts } from "@/modules/staff/staff.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

async function requireStaff() {
  try {
    return await ensureStaffUserService();
  } catch {
    return null;
  }
}

/** Compañías pendientes de la aprobación manual de Jose. Solo personal. */
export async function GET() {
  const staff = await requireStaff();
  if (!staff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  try {
    const pending = await listPendingBusinessAccounts();
    return NextResponse.json({ pending });
  } catch (error) {
    console.error("[staff/business] GET", error);
    return NextResponse.json(
      { error: "No se pudo cargar la lista de compañías pendientes." },
      { status: 500 },
    );
  }
}

const createBusinessSchema = z.object({
  businessName: z.string().trim().min(2).max(160),
  phone: z.string().trim().max(40).optional().default(""),
  email: z.string().trim().email().max(160),
  employerIdentificationNumber: z.string().trim().min(9).max(20),
  locale: z.enum(["es", "en"]).optional().default("es"),
});

/**
 * Crear la cuenta de una compañía desde el mostrador o la llamada:
 * usa el registro de empresa de siempre, así que la cuenta nace
 * PENDIENTE de la aprobación manual de Jose y sin precios de compañía
 * hasta que él la apruebe. Nunca se autoaprueba.
 */
export async function POST(req: Request) {
  if (!isSameOriginFormRequest(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const staff = await requireStaff();
  if (!staff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }
  const parsed = createBusinessSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos no válidos para crear la cuenta de compañía." },
      { status: 400 },
    );
  }

  try {
    await registerBusinessService(
      {
        businessName: parsed.data.businessName,
        phone: parsed.data.phone,
        email: parsed.data.email,
        employerIdentificationNumber: parsed.data.employerIdentificationNumber,
      },
      parsed.data.locale,
    );
    return NextResponse.json({ status: "pending" }, { status: 201 });
  } catch (error) {
    console.error("[staff/business] POST", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "No se pudo crear la cuenta de compañía.",
      },
      { status: 400 },
    );
  }
}
