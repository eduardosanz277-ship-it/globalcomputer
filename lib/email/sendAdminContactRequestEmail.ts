import { getBrandedEmailFooterContact } from "@/lib/email/branded-email-contact.server";
import { getAppBaseUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/email/escapeHtml";
import {
  EMAIL_BRAND_NAME,
  resolveEmailFrom,
} from "@/lib/email/email-brand";
import { wrapBrandedEmail } from "@/lib/email/templates/brandedEmailShell";
import {
  getContactPropertyTypeOption,
  getContactServiceOption,
} from "@/modules/site/contact-requests.schema";

/**
 * Datos de una solicitud web tal como quedan guardados en
 * `contact_messages`. Estructural a propósito: sirve igual para el envío
 * en vivo del formulario y para la reconciliación, que reconstruye la
 * entrada desde la fila guardada.
 */
export type AdminContactRequestEmailInput = {
  name: string;
  email: string;
  phone?: string | null;
  subject: string;
  message: string;
  service?: string | null;
  property_type?: string | null;
  sms_consent?: boolean;
};

/**
 * Buzón que recibe el aviso de cada solicitud web (orden de Jose,
 * 2026-12-16). Se puede redirigir sin tocar código con
 * `CONTACT_LEAD_ALERT_EMAIL`.
 */
export const CONTACT_LEAD_ALERT_EMAIL_DEFAULT = "globalcomputer1024@gmail.com";

function resolveLeadAlertEmail(): string {
  return (
    process.env.CONTACT_LEAD_ALERT_EMAIL?.trim() ||
    CONTACT_LEAD_ALERT_EMAIL_DEFAULT
  );
}

function detailRow(label: string, value: string): string {
  return `
    <tr>
      <td style="padding:8px 0;font-size:13px;line-height:1.5;color:#6b7280;width:38%;vertical-align:top;">${escapeHtml(label)}</td>
      <td style="padding:8px 0;font-size:15px;line-height:1.5;color:#0f172a;font-weight:600;">${escapeHtml(value)}</td>
    </tr>
  `;
}

function formatLeadDate(date: Date): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "America/New_York",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/**
 * Avisa a Jose por correo de cada solicitud que aterriza en
 * `/api/contact-requests` (asistente «Arma tu sistema», formulario de
 * estimado de cada servicio y formulario de contacto), con el resumen
 * completo tal como queda en el panel.
 *
 * Nunca lanza: si el correo falla, devuelve `{ sent: false }` y el error
 * queda en logs; el lead ya quedó guardado en el panel antes de llamar
 * a esta función.
 */
export async function sendAdminContactRequestEmail(
  data: AdminContactRequestEmailInput,
): Promise<{ sent: boolean; error?: string }> {
  try {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const toEmail = resolveLeadAlertEmail();

    if (!apiKey || !toEmail) {
      console.warn(
        "[email] admin contact request: RESEND_API_KEY no configurado; no se envió el aviso de la solicitud.",
      );
      return { sent: false, error: "RESEND_API_KEY no configurado" };
    }

    const brand = EMAIL_BRAND_NAME;
    const from = resolveEmailFrom();
    const name = data.name.trim() || "—";
    const subject = `Nueva solicitud web: ${data.subject} — ${name}`;
    const serviceOption = getContactServiceOption(data.service);
    const propertyTypeOption = getContactPropertyTypeOption(
      data.property_type,
    );
    const panelUrl = `${getAppBaseUrl()}/admin/contacts`;
    const messageHtml = escapeHtml(data.message).replace(/\n/g, "<br />");

    const bodyHtml = `
    <p style="margin:0 0 18px 0;font-size:15px;line-height:1.65;color:#4b5563;">
      Entró una solicitud nueva por la web de ${escapeHtml(brand)}. Ya quedó guardada en el panel; este correo es el aviso con su resumen completo.
    </p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 8px 0;">
      ${detailRow("Fecha y hora", formatLeadDate(new Date()))}
      ${detailRow("Asunto", data.subject)}
      ${detailRow("Nombre", name)}
      ${detailRow("Teléfono", data.phone?.trim() || "—")}
      ${detailRow("Correo", data.email.trim().toLowerCase())}
      ${serviceOption ? detailRow("Servicio", serviceOption.labelEs) : ""}
      ${propertyTypeOption ? detailRow("Tipo de propiedad", propertyTypeOption.labelEs) : ""}
      ${detailRow("Acepta SMS", data.sms_consent ? "Sí" : "No")}
    </table>
    <p style="margin:16px 0 8px 0;font-size:13px;line-height:1.5;color:#6b7280;">Detalle completo de la solicitud</p>
    <div style="margin:0 0 24px 0;padding:14px 16px;background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;font-size:14px;line-height:1.65;color:#0f172a;">
      ${messageHtml}
    </div>
    <div style="text-align:center;">
      <a href="${escapeHtml(panelUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;line-height:1;padding:14px 24px;border-radius:8px;">Ver en el panel</a>
    </div>
  `;

    const footerContact = await getBrandedEmailFooterContact();

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [toEmail.toLowerCase()],
        replyTo: data.email.trim().toLowerCase(),
        subject,
        html: wrapBrandedEmail({
          locale: "es",
          title: subject,
          bannerSubtitle: "Nueva solicitud web",
          preheader: `Nueva solicitud de ${name} en ${brand}: ${data.subject}.`,
          bodyHtml,
          footerContact,
        }),
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      console.error(
        "[email] Resend error (admin contact request):",
        res.status,
        body,
      );
      return { sent: false, error: `Resend HTTP ${res.status}` };
    }

    return { sent: true };
  } catch (error) {
    console.error("[email] admin contact request send failed:", error);
    return {
      sent: false,
      error: error instanceof Error ? error.message : "Error desconocido",
    };
  }
}
