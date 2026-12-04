import { resolveEmailFrom } from "@/lib/email/email-brand";
import {
  renderAdminPickupOrderEmail,
  renderAdminPickupOrderEmailSubject,
  type AdminPickupOrderTemplateInput,
} from "@/lib/email/templates/adminPickupOrderTemplate";
import { resolveAppLocale } from "@/lib/i18n/parse-locale";
import type { Locale } from "@/components/i18n/translations";
import { getPublicSiteContact } from "@/lib/site-contact.server";

/**
 * Notifica al correo de Ajustes (`support_email` en `/admin/settings`)
 * cuando una compañía envía una orden de recogida en tienda pendiente
 * de confirmación.
 *
 * Requiere RESEND_API_KEY. El idioma se controla con ADMIN_LOCALE (por defecto "es").
 */
export async function sendAdminPickupOrderEmail(
  input: Omit<AdminPickupOrderTemplateInput, "locale">,
): Promise<{ sent: boolean }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const contact = await getPublicSiteContact();
  const toEmail = contact.email.trim();

  if (!apiKey || !toEmail) {
    console.warn(
      "[email] admin pickup alert: RESEND_API_KEY no configurado o falta el email de Ajustes.",
    );
    return { sent: false };
  }

  const locale = resolveAppLocale(process.env.ADMIN_LOCALE) as Locale;
  const fullInput: AdminPickupOrderTemplateInput = { ...input, locale };
  const from = resolveEmailFrom();

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [toEmail.toLowerCase()],
      subject: renderAdminPickupOrderEmailSubject(fullInput),
      html: renderAdminPickupOrderEmail(fullInput),
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error("[email] Resend error (admin pickup order):", res.status, body);
    return { sent: false };
  }

  return { sent: true };
}
