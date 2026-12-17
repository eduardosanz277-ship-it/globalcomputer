import { NextResponse } from "next/server";
import { reconcilePendingLeadAlerts } from "@/lib/email/lead-alert";

/**
 * Reconciliación programada de avisos por correo de solicitudes web
 * (Vercel Cron, ver `vercel.json`). Reenvía el aviso de todo lead real
 * de los últimos 30 días que no conste como «enviado», para que
 * ninguna solicitud quede sin su correo aunque el envío inicial falle.
 *
 * Protegido con `CRON_SECRET` (Vercel Cron lo manda como
 * `Authorization: Bearer <CRON_SECRET>`). Sin el secreto configurado,
 * el endpoint queda deshabilitado.
 */

export const dynamic = "force-dynamic";

async function handle(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: "Reconciliación no configurada (falta CRON_SECRET)." },
      { status: 503 },
    );
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const summary = await reconcilePendingLeadAlerts({
    maxAgeDays: 30,
    limit: 200,
    minStaleMinutes: 5,
  });
  return NextResponse.json({ ok: true, ...summary });
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
