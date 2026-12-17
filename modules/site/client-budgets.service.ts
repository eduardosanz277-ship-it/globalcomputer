/**
 * «Mis presupuestos solicitados» (Jose, 2026-12-16 22:06): el
 * historial REAL de cotizaciones que el cliente envió desde la
 * vía «Ya sé lo que necesito», consultable al volver a entrar a
 * su cuenta.
 *
 * Enlace cuenta↔lead: el que el sistema ya soporta. Los leads
 * viven en `contact_messages` con el correo del cliente (sin
 * columna de usuario); el historial filtra por el correo de la
 * sesión y por los asuntos propios de esta vía, y reconstruye la
 * lista y el total desde el cuerpo guardado con
 * `parseSelfBuildLeadMessage` — lo que el cliente ve es
 * exactamente lo que quedó en el panel de Jose, sin datos
 * paralelos que puedan divergir.
 *
 * La lectura va con el cliente admin SOLO en el servidor y SOLO
 * para el correo del usuario autenticado que la pide.
 */
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import {
  isSelfBuildLeadSubject,
  parseSelfBuildLeadMessage,
  type ParsedSelfBuildLeadItem,
} from "@/components/services/self-build";

export type ClientBudget = {
  id: string;
  createdAt: string;
  subject: string;
  items: ParsedSelfBuildLeadItem[];
  total: number | null;
  missingReference: string | null;
  /** La tienda ya lo vio en su panel (is_read de contact_messages). */
  seenByStore: boolean;
};

export async function listClientBudgets(
  email: string,
): Promise<ClientBudget[]> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return [];

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("contact_messages")
    .select("id, created_at, subject, message, is_read")
    .eq("email", normalized)
    .eq("is_spam", false)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    console.warn("[client-budgets] query:", error.message);
    return [];
  }

  const budgets: ClientBudget[] = [];
  for (const row of data ?? []) {
    const subject = typeof row.subject === "string" ? row.subject : "";
    if (!isSelfBuildLeadSubject(subject)) continue;
    const parsed = parseSelfBuildLeadMessage(
      typeof row.message === "string" ? row.message : "",
    );
    budgets.push({
      id: row.id as string,
      createdAt: row.created_at as string,
      subject,
      items: parsed.items,
      total: parsed.total,
      missingReference: parsed.missingReference,
      seenByStore: Boolean(row.is_read),
    });
    if (budgets.length >= 20) break;
  }
  return budgets;
}
