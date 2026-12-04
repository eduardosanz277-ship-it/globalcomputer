import { getBrandedEmailFooterContact } from "@/lib/email/branded-email-contact.server";
import { resolveEmailFrom } from "@/lib/email/email-brand";
import {
  renderPickupOrderRequestEmailSubject,
  renderPickupOrderRequestEmailTemplate,
  type PickupOrderRequestTemplateInput,
} from "@/lib/email/templates/pickupOrderRequestTemplate";

/**
 * Notifica a la compañía que se recibió su orden de recogida en tienda
 * (pendiente de confirmación, sin cargo).
 * Requiere `RESEND_API_KEY`. From: `EMAIL_FROM` o el mismo del OTP.
 */
export async function sendPickupOrderRequestEmail(
  to: string,
  input: PickupOrderRequestTemplateInput,
): Promise<{ sent: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = resolveEmailFrom();

  if (!apiKey?.trim()) {
    console.warn(
      "[email] RESEND_API_KEY no configurado; no se envió aviso de recogida.",
    );
    return { sent: false };
  }

  const footerContact = await getBrandedEmailFooterContact();

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to.trim().toLowerCase()],
      subject: renderPickupOrderRequestEmailSubject(input),
      html: renderPickupOrderRequestEmailTemplate({ ...input, footerContact }),
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error("[email] Resend error (pickup order):", res.status, body);
    return { sent: false };
  }

  return { sent: true };
}
