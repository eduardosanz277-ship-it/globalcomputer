import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";

/**
 * Estado del aviso por correo de cada solicitud web (orden de Jose,
 * 2026-12-16: «yo necesito que el correo no falle, que vayan TODOS»).
 *
 * La tabla `contact_messages` no tiene columnas para este estado y el
 * DDL en Supabase se aplica a mano por el editor SQL, así que el estado
 * vive en `app_config`, la tabla llave/valor existente del sitio, bajo
 * la llave dedicada `lead_email_alert_states`: un JSON con el estado
 * por id de lead. No guarda datos personales: solo estado, intentos y
 * marcas de tiempo. (El bucket de Storage se descartó: solo acepta
 * imágenes y PDF.)
 */

const ALERT_STATES_KEY = "lead_email_alert_states";
const MAX_ENTRIES = 500;

export type LeadAlertState = {
  status: "enviado" | "pendiente" | "fallido";
  attempts: number;
  sentAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  updatedAt: string;
};

type LeadAlertLedger = Record<string, LeadAlertState>;

async function readLedger(): Promise<LeadAlertLedger> {
  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("app_config")
      .select("value")
      .eq("key", ALERT_STATES_KEY)
      .maybeSingle();
    if (error || !data?.value) return {};
    const parsed = JSON.parse(data.value as string) as LeadAlertLedger;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    console.error("[lead-alert] no se pudo leer el estado de avisos:", error);
    return {};
  }
}

export async function getLeadAlertState(
  leadId: string,
): Promise<LeadAlertState | null> {
  const ledger = await readLedger();
  return ledger[leadId] ?? null;
}

export async function setLeadAlertState(
  leadId: string,
  state: Omit<LeadAlertState, "updatedAt">,
): Promise<void> {
  try {
    const supabase = createSupabaseAdminClient();
    const ledger = await readLedger();
    ledger[leadId] = { ...state, updatedAt: new Date().toISOString() };

    // Poda simple: si crece demasiado, se conservan las entradas más
    // recientes (la reconciliación solo mira 30 días hacia atrás).
    const entries = Object.entries(ledger);
    if (entries.length > MAX_ENTRIES) {
      entries.sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt));
      for (const [key] of entries.slice(MAX_ENTRIES)) {
        delete ledger[key];
      }
    }

    const { error } = await supabase.from("app_config").upsert(
      { key: ALERT_STATES_KEY, value: JSON.stringify(ledger) },
      { onConflict: "key" },
    );
    if (error) {
      console.error(
        "[lead-alert] no se pudo guardar el estado del aviso:",
        error,
      );
    }
  } catch (error) {
    console.error("[lead-alert] error guardando el estado del aviso:", error);
  }
}
