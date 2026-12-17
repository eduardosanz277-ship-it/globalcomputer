import { NextResponse } from "next/server";
import { z } from "zod";
import { isSameOriginFormRequest } from "@/lib/http/same-origin";
import { ensureStaffUserService } from "@/modules/auth/auth.service";
import { registerQuoteClient } from "@/modules/site/register-quote-client.service";
import {
  getStaffClientDetail,
  listStaffAccounts,
  searchStaffClients,
  StaffServiceError,
} from "@/modules/staff/staff.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

async function requireStaff() {
  try {
    return await ensureStaffUserService();
  } catch {
    return null;
  }
}

/**
 * Directorio y búsqueda de cuentas (compañía o cliente final): sin `q`
 * (o con menos de 2 letras) devuelve las cuentas más recientes; con
 * `?q=` busca por nombre, empresa, teléfono, correo o EIN; con `?id=`
 * devuelve el detalle de una cuenta. Solo personal.
 */
export async function GET(req: Request) {
  const staff = await requireStaff();
  if (!staff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  const url = new URL(req.url);
  const id = url.searchParams.get("id")?.trim();
  try {
    if (id) {
      const detail = await getStaffClientDetail(id);
      return NextResponse.json(detail);
    }
    const q = (url.searchParams.get("q") ?? "").trim();
    const roleParam = url.searchParams.get("role");
    const kind =
      roleParam === "business"
        ? "BUSINESS"
        : roleParam === "client"
          ? "CLIENT"
          : undefined;
    const clients =
      q.length >= 2
        ? await searchStaffClients(q, kind)
        : await listStaffAccounts(30, kind);
    return NextResponse.json({ clients });
  } catch (error) {
    if (error instanceof StaffServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("[staff/clients] GET", error);
    return NextResponse.json(
      { error: "No se pudo completar la búsqueda." },
      { status: 500 },
    );
  }
}

const createClientSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().max(40).optional().default(""),
  locale: z.enum(["es", "en"]).optional().default("es"),
});

/**
 * Crear la cuenta de un cliente final en el momento (llamada o
 * mostrador): queda activa al instante, sin contraseña; el cliente
 * entra después con el código que el login manda a su correo. Es el
 * mismo patrón de alta administrada del registro desde cotización.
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
  const parsed = createClientSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos no válidos para crear la cuenta." },
      { status: 400 },
    );
  }

  try {
    const result = await registerQuoteClient({
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      locale: parsed.data.locale,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("[staff/clients] POST", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "No se pudo crear la cuenta del cliente.",
      },
      { status: 400 },
    );
  }
}
