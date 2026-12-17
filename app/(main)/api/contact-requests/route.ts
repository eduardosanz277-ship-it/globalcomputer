import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { formatServerErrorMessage } from "@/lib/errors/format-server-error";
import { isNetworkActionError } from "@/lib/errors/network-action-error";
import { isSameOriginFormRequest } from "@/lib/http/same-origin";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { translate } from "@/lib/i18n/get-translation";
import { verifyTurnstileToken } from "@/lib/turnstile";
import {
  CONTACT_HONEYPOT_FIELD,
  contactRequestFormSchema,
  getContactPropertyTypeOption,
  getContactServiceOption,
  isContactHoneypotFilled,
} from "@/modules/site/contact-requests.schema";
import {
  ContactRateLimitError,
  enforceContactRequestRateLimit,
  recordContactRequestSubmission,
} from "@/modules/site/contact-request-rate-limit";
import { createContactRequest } from "@/modules/site/contact-requests.service";
import {
  reconcilePendingLeadAlerts,
  sendAndRecordLeadAlert,
} from "@/lib/email/lead-alert";
import { splitFullName, upsertGhlContact } from "@/lib/ghl";

/**
 * Todo POST rechazado queda registrado con su motivo en una línea
 * estructurada `[contact-rejected]`, consultable en los logs de
 * runtime de Vercel (antes, los rechazos de validación y de Turnstile
 * salían sin dejar rastro y un envío perdido era indiagnosticable,
 * caza de Jose del 2026-12-16). Sin datos personales en claro: el
 * correo va como hash corto.
 */
function logContactRejection(
  reason: string,
  details: Record<string, unknown> = {},
): void {
  console.warn(`[contact-rejected] ${JSON.stringify({ reason, ...details })}`);
}

function shortEmailHash(email: string | undefined): string | undefined {
  if (!email) return undefined;
  return createHash("sha256")
    .update(email.trim().toLowerCase())
    .digest("hex")
    .slice(0, 12);
}

export async function POST(req: Request) {
  const remoteIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    undefined;

  if (!isSameOriginFormRequest(req)) {
    logContactRejection("FORBIDDEN", { ip: remoteIp });
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    logContactRejection("BAD_JSON", { ip: remoteIp });
    return NextResponse.json(
      { error: "El cuerpo de la solicitud debe ser JSON válido." },
      { status: 400 },
    );
  }

  const parsed = contactRequestFormSchema.safeParse(payload);
  if (!parsed.success) {
    logContactRejection("VALIDATION", {
      ip: remoteIp,
      emailHash: shortEmailHash(
        typeof (payload as Record<string, unknown>)?.email === "string"
          ? ((payload as Record<string, unknown>).email as string)
          : undefined,
      ),
      fields: parsed.error.issues.map((issue) => issue.path.join(".")),
    });
    return NextResponse.json(
      { error: "Datos no válidos para la solicitud de contacto." },
      { status: 400 },
    );
  }

  // Atribución UTM de la visita (campañas): el formulario la adjunta al
  // cuerpo cuando la sesión aterrizó con UTM. Se lee del cuerpo crudo,
  // igual que el token de Turnstile, con tope de longitud; el esquema del
  // formulario no cambia.
  const rawPayload = payload as Record<string, unknown>;
  const readUtm = (key: string): string | undefined => {
    const value = rawPayload?.[key];
    if (typeof value !== "string") return undefined;
    const clean = value.trim().slice(0, 200);
    return clean ? clean : undefined;
  };
  const utm = {
    utmSource: readUtm("utm_source"),
    utmMedium: readUtm("utm_medium"),
    utmCampaign: readUtm("utm_campaign"),
  };
  const hasUtm = Boolean(utm.utmSource || utm.utmMedium || utm.utmCampaign);

  const locale = await getServerLocale();

  // Verificación Cloudflare Turnstile
  const turnstileToken =
    typeof (payload as Record<string, unknown>)?.cf_turnstile_response === "string"
      ? ((payload as Record<string, unknown>).cf_turnstile_response as string)
      : null;
  const turnstile = await verifyTurnstileToken(turnstileToken, remoteIp);
  if (!turnstile.success) {
    logContactRejection("TURNSTILE", {
      ip: remoteIp,
      emailHash: shortEmailHash(parsed.data.email),
      errorCodes: turnstile.errorCodes,
    });
    return NextResponse.json(
      {
        error: translate(locale, "contactPage.errors.turnstileFailed"),
        code: "TURNSTILE" as const,
      },
      { status: 400 },
    );
  }

  try {
    const honeypotFilled = isContactHoneypotFilled(
      parsed.data[CONTACT_HONEYPOT_FIELD],
    );
    if (honeypotFilled) {
      console.warn(
        "[contact] honeypot filled; marking message as possible spam but keeping it for review.",
      );
    }
    await enforceContactRequestRateLimit(
      req,
      parsed.data.email,
      parsed.data.phone ?? undefined,
    );
    const leadId = await createContactRequest(parsed.data, {
      isSpam: honeypotFilled,
      spamReason: honeypotFilled ? "honeypot" : undefined,
    });
    // Puente al CRM (GoHighLevel): los envíos legítimos entran como contacto
    // con la etiqueta lead-web más la del servicio y la del tipo de
    // propiedad que el cliente seleccionó en el formulario. upsertGhlContact
    // nunca lanza, así que un fallo del CRM no afecta la respuesta del
    // formulario. El asunto, el servicio y el tipo viajan también en texto
    // claro dentro de la nota.
    if (!honeypotFilled) {
      // Aviso por correo a Jose de cada solicitud (orden del 2026-12-16:
      // «que vayan TODOS a mi correo»). Va DESPUÉS de guardar el lead y
      // con reintentos; sendAndRecordLeadAlert nunca lanza, así que un
      // fallo del correo jamás tumba el envío del cliente. El estado
      // del aviso queda persistido por lead y la reconciliación
      // (cron + oportunista, abajo) reenvía los que queden pendientes.
      if (leadId) {
        const alertResult = await sendAndRecordLeadAlert(leadId, {
          name: parsed.data.name,
          email: parsed.data.email,
          phone: parsed.data.phone,
          subject: parsed.data.subject,
          message: parsed.data.message,
          service: parsed.data.service,
          property_type: parsed.data.property_type,
          sms_consent: parsed.data.sms_consent,
        });
        if (!alertResult.sent) {
          console.error(
            `[contact] aviso por correo no enviado tras ${alertResult.attempts} intentos; queda para reconciliación. Lead ${leadId}.`,
          );
        }
        // Reconciliación oportunista: cada solicitud nueva reintenta
        // los avisos recientes que consten sin enviar.
        await reconcilePendingLeadAlerts({
          excludeLeadId: leadId,
          limit: 20,
          minStaleMinutes: 10,
        });
      }
      const { firstName, lastName } = splitFullName(parsed.data.name);
      const serviceOption = getContactServiceOption(parsed.data.service);
      const propertyTypeOption = getContactPropertyTypeOption(
        parsed.data.property_type,
      );
      await upsertGhlContact({
        firstName,
        lastName,
        email: parsed.data.email,
        phone: parsed.data.phone,
        tags: [
          "lead-web",
          ...(serviceOption ? [serviceOption.tag] : []),
          ...(propertyTypeOption ? [propertyTypeOption.tag] : []),
        ],
        source: "Sitio web - Formulario de contacto",
        ...(hasUtm ? utm : {}),
        note: [
          `Asunto: ${parsed.data.subject}`,
          ...(serviceOption
            ? [`Servicio: ${serviceOption.labelEs}`]
            : []),
          ...(propertyTypeOption
            ? [`Tipo de propiedad: ${propertyTypeOption.labelEs}`]
            : []),
          ...(hasUtm
            ? [
                "",
                "Origen de campaña:",
                ...(utm.utmSource ? [`utm_source: ${utm.utmSource}`] : []),
                ...(utm.utmMedium ? [`utm_medium: ${utm.utmMedium}`] : []),
                ...(utm.utmCampaign
                  ? [`utm_campaign: ${utm.utmCampaign}`]
                  : []),
              ]
            : []),
          "",
          parsed.data.message,
          ...(parsed.data.sms_consent
            ? ["", "El cliente aceptó recibir mensajes SMS."]
            : []),
        ].join("\n"),
      });
    }
    await recordContactRequestSubmission(
      req,
      parsed.data.email,
      parsed.data.phone ?? undefined,
    );
    return NextResponse.json(
      { message: "Mensaje enviado correctamente" },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ContactRateLimitError) {
      logContactRejection("RATE_LIMIT", {
        ip: remoteIp,
        emailHash: shortEmailHash(parsed.data.email),
      });
      return NextResponse.json(
        {
          error: translate(locale, "contactPage.errors.rateLimit"),
          code: "RATE_LIMIT" as const,
        },
        { status: 429 },
      );
    }
    console.error("contact-requests POST error:", error);
    const network = isNetworkActionError(error);
    return NextResponse.json(
      {
        error: formatServerErrorMessage(error, locale, "contactPage.toastError"),
        ...(network ? { code: "NETWORK" as const } : {}),
      },
      { status: network ? 503 : 500 },
    );
  }
}
