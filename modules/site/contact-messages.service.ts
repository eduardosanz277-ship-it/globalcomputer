import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import {
  getContactPropertyTypeOption,
  getContactServiceOption,
} from "./contact-requests.schema";

export type CreateContactMessagePayload = {
  name: string;
  email: string;
  phone: string | null;
  subject: string;
  message: string;
  /** Servicio seleccionado en el formulario (valor canónico del selector). */
  service?: string | null;
  /** Tipo de propiedad seleccionado (valor canónico del selector). */
  propertyType?: string | null;
  /** Consentimiento explícito para recibir SMS. */
  smsConsent?: boolean;
  /** Marcado interno para bots/spam (honeypot, patrones, etc.). */
  isSpam?: boolean;
  spamReason?: string | null;
};

/**
 * PostgREST devuelve PGRST204 cuando la fila incluye una columna que aún no
 * existe en la base (la migración 20261128120000 sin aplicar).
 */
function isMissingColumnError(error: { code?: string; message?: string }) {
  return (
    error.code === "PGRST204" ||
    /schema cache/i.test(error.message ?? "") ||
    /column/i.test(error.message ?? "")
  );
}

/**
 * Bloque estructurado con servicio y tipo, para guardar los valores dentro
 * del mensaje mientras la base no tenga las columnas dedicadas.
 */
function buildServiceDataBlock(payload: CreateContactMessagePayload): string {
  const service = getContactServiceOption(payload.service);
  const propertyType = getContactPropertyTypeOption(payload.propertyType);
  const lines: string[] = [];
  if (service) lines.push(`Servicio: ${service.labelEs}`);
  if (propertyType) lines.push(`Tipo de propiedad: ${propertyType.labelEs}`);
  return lines.length > 0 ? `\n\n---\n${lines.join("\n")}` : "";
}

/**
 * Inserta un mensaje desde el formulario público (solo service role).
 * Devuelve el id del registro creado (lo usa el aviso por correo para
 * llevar el estado de envío por lead).
 */
export async function createContactMessage(
  payload: CreateContactMessagePayload,
): Promise<string | null> {
  const supabase = createSupabaseAdminClient();
  const baseRow = {
    name: payload.name.trim(),
    email: payload.email.trim(),
    phone: payload.phone?.trim() ? payload.phone.trim() : null,
    subject: payload.subject.trim(),
    message: payload.message.trim(),
    sms_consent: Boolean(payload.smsConsent),
    is_spam: Boolean(payload.isSpam),
    spam_reason: payload.spamReason?.trim() || null,
  };

  const { data, error } = await supabase
    .from("contact_messages")
    .insert({
      ...baseRow,
      service: payload.service ?? null,
      property_type: payload.propertyType ?? null,
    })
    .select("id")
    .single();

  if (!error) return (data?.id as string | undefined) ?? null;

  if (!isMissingColumnError(error)) {
    throw error;
  }

  // La migración de columnas aún no se aplicó en esta base: se reintenta sin
  // las columnas nuevas y los valores viajan estructurados al final del
  // mensaje, para no perderlos ni romper el envío.
  const { data: retryData, error: retryError } = await supabase
    .from("contact_messages")
    .insert({
      ...baseRow,
      message: baseRow.message + buildServiceDataBlock(payload),
    })
    .select("id")
    .single();

  if (retryError) {
    throw retryError;
  }

  return (retryData?.id as string | undefined) ?? null;
}
