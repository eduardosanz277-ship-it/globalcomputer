import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import {
  getLeadAlertState,
  setLeadAlertState,
} from "@/lib/email/lead-alert-store";
import {
  sendAdminContactRequestEmail,
  type AdminContactRequestEmailInput,
} from "@/lib/email/sendAdminContactRequestEmail";

/**
 * Envío confiable del aviso por correo de una solicitud web: reintentos
 * con espera creciente dentro de la llamada y estado persistido por
 * lead, para que la reconciliación sepa cuáles avisos faltan.
 */

const RETRY_DELAYS_MS = [0, 1500, 4000];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type LeadAlertSendResult = {
  sent: boolean;
  attempts: number;
  error?: string;
};

/**
 * Intenta el aviso hasta `maxAttempts` veces. Nunca lanza.
 */
export async function sendLeadAlertWithRetry(
  data: AdminContactRequestEmailInput,
  maxAttempts = RETRY_DELAYS_MS.length,
): Promise<LeadAlertSendResult> {
  let lastError: string | undefined;
  const attempts = Math.max(1, Math.min(maxAttempts, RETRY_DELAYS_MS.length));
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const delay = RETRY_DELAYS_MS[attempt - 1] ?? 0;
    if (delay > 0) await sleep(delay);
    const result = await sendAdminContactRequestEmail(data);
    if (result.sent) {
      return { sent: true, attempts: attempt };
    }
    lastError = result.error;
    console.warn(
      `[lead-alert] intento ${attempt}/${attempts} del aviso falló: ${lastError ?? "sin detalle"}`,
    );
  }
  return { sent: false, attempts, error: lastError };
}

/**
 * Envía el aviso de un lead ya guardado y deja su estado persistido
 * (enviado / fallido con el conteo total de intentos). Nunca lanza.
 */
export async function sendAndRecordLeadAlert(
  leadId: string,
  data: AdminContactRequestEmailInput,
  maxAttempts = RETRY_DELAYS_MS.length,
): Promise<LeadAlertSendResult> {
  const previous = await getLeadAlertState(leadId);
  if (previous?.status === "enviado") {
    return { sent: true, attempts: 0 };
  }
  const result = await sendLeadAlertWithRetry(data, maxAttempts);
  await setLeadAlertState(leadId, {
    status: result.sent ? "enviado" : "fallido",
    attempts: (previous?.attempts ?? 0) + result.attempts,
    sentAt: result.sent ? new Date().toISOString() : (previous?.sentAt ?? null),
    lastAttemptAt: new Date().toISOString(),
    lastError: result.sent ? null : (result.error ?? "Error desconocido"),
  });
  return result;
}

type ContactMessageRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  subject: string;
  message: string;
  service: string | null;
  property_type: string | null;
  sms_consent: boolean | null;
  created_at: string;
};

function rowToAlertInput(row: ContactMessageRow): AdminContactRequestEmailInput {
  return {
    name: row.name,
    email: row.email,
    phone: row.phone,
    subject: row.subject,
    message: row.message,
    service: row.service,
    property_type: row.property_type,
    sms_consent: Boolean(row.sms_consent),
  };
}

export type LeadAlertReconcileSummary = {
  checked: number;
  sent: number;
  failed: number;
  skipped: number;
};

/**
 * Reconciliación: revisa las solicitudes reales (no spam) de los
 * últimos `maxAgeDays` días y reenvía el aviso de todas las que no
 * consten como «enviado». Es la red de seguridad para que NINGUNA
 * solicitud quede sin su correo aunque el envío inicial haya fallado.
 * Nunca lanza.
 */
export async function reconcilePendingLeadAlerts(options?: {
  maxAgeDays?: number;
  limit?: number;
  minStaleMinutes?: number;
  excludeLeadId?: string;
}): Promise<LeadAlertReconcileSummary> {
  const summary: LeadAlertReconcileSummary = {
    checked: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
  };
  try {
    const maxAgeDays = options?.maxAgeDays ?? 30;
    const limit = options?.limit ?? 200;
    const minStaleMinutes = options?.minStaleMinutes ?? 10;
    const since = new Date(
      Date.now() - maxAgeDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("contact_messages")
      .select(
        "id, name, email, phone, subject, message, service, property_type, sms_consent, created_at",
      )
      .eq("is_spam", false)
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .limit(limit);

    if (error) {
      console.error("[lead-alert] reconciliación: error leyendo leads:", error);
      return summary;
    }

    const rows = (data ?? []) as ContactMessageRow[];
    const staleBefore = Date.now() - minStaleMinutes * 60 * 1000;

    for (const row of rows) {
      if (options?.excludeLeadId && row.id === options.excludeLeadId) {
        continue;
      }
      summary.checked++;
      const state = await getLeadAlertState(row.id);
      if (state?.status === "enviado") {
        summary.skipped++;
        continue;
      }
      // Si el último intento es muy reciente, otro proceso puede estar
      // en ello ahora mismo: se deja para la próxima pasada.
      if (
        state?.lastAttemptAt &&
        new Date(state.lastAttemptAt).getTime() > staleBefore
      ) {
        summary.skipped++;
        continue;
      }
      const result = await sendAndRecordLeadAlert(
        row.id,
        rowToAlertInput(row),
        2,
      );
      if (result.sent) {
        summary.sent++;
      } else {
        summary.failed++;
      }
    }
  } catch (error) {
    console.error("[lead-alert] reconciliación falló:", error);
  }
  return summary;
}
