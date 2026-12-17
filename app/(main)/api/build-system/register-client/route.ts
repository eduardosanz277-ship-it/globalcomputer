import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/components/i18n/translations";
import type { Locale } from "@/components/i18n/translations";
import { isSameOriginFormRequest } from "@/lib/http/same-origin";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { registerQuoteClient } from "@/modules/site/register-quote-client.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_PATTERN = /^[A-Za-zÁÉÍÓÚÜáéíóúüÑñ' -]+$/;

/**
 * Alta del cliente al enviar su cotización en «Ya sé lo que
 * necesito» (Jose, 2026-12-16 22:03). Protegida como el resto de
 * formularios del sitio: mismo origen + Turnstile verificado en el
 * servidor. El alta usa la maquinaria de cuentas existente (ver el
 * servicio); este endpoint no abre sesión ni manda correos.
 */
export async function POST(req: Request) {
  const remoteIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    undefined;

  if (!isSameOriginFormRequest(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const email =
    typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
  const locale: Locale =
    typeof payload.locale === "string" &&
    SUPPORTED_LOCALES.includes(payload.locale as Locale)
      ? (payload.locale as Locale)
      : DEFAULT_LOCALE;
  const turnstileToken =
    typeof payload.cf_turnstile_response === "string"
      ? payload.cf_turnstile_response
      : "";

  if (
    name.length < 2 ||
    name.length > 100 ||
    !NAME_PATTERN.test(name) ||
    !EMAIL_PATTERN.test(email) ||
    email.length > 160 ||
    phone.length > 40
  ) {
    return NextResponse.json({ error: "Invalid data" }, { status: 400 });
  }

  const turnstile = await verifyTurnstileToken(turnstileToken, remoteIp);
  if (!turnstile.success) {
    return NextResponse.json(
      { error: "Turnstile verification failed", code: "TURNSTILE" },
      { status: 403 },
    );
  }

  try {
    const result = await registerQuoteClient({
      fullName: name,
      email,
      phone,
      locale,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[build-system/register-client] failed", error);
    return NextResponse.json(
      { error: "Registration failed" },
      { status: 500 },
    );
  }
}
