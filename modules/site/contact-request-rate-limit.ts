import { createHash } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";

/**
 * Límites del formulario de contacto, en dos pisos (principio de Jose,
 * 2026-12-16: un formulario NUNCA pierde la solicitud de un cliente
 * real):
 *
 * - Piso BLANDO (1/min, 5/h por IP y por correo): al superarlo SOLO se
 *   registra el aviso estructurado `[contact-rate-limit]` en logs y la
 *   solicitud sigue su curso. Este módulo se invoca DESPUÉS de que el
 *   servidor ya validó el Turnstile, así que todo lo que llega aquí
 *   trae una verificación de humano válida: un cliente que reintenta
 *   (corrigió un dato, envió dos formularios seguidos, probó varias
 *   veces) jamás pierde su solicitud por el contador blando.
 * - Piso DURO (20/min, 60/h por IP y por correo): es el techo
 *   anti-abuso real; solo ahí se responde 429.
 *
 * Los contadores SOLO cuentan envíos ACEPTADOS:
 * `recordContactRequestSubmission` se llama al final del camino feliz,
 * así que los intentos rechazados antes (400 de validación, 403,
 * Turnstile fallido) nunca consumen cuota de nadie.
 */
const SOFT_PER_MINUTE = 1;
const SOFT_PER_HOUR = 5;
const HARD_PER_MINUTE = 20;
const HARD_PER_HOUR = 60;

export class ContactRateLimitError extends Error {
  readonly code = "RATE_LIMIT" as const;
  constructor() {
    super("RATE_LIMIT");
    this.name = "ContactRateLimitError";
  }
}

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const real = req.headers.get("x-real-ip")?.trim();
  return forwarded || real || "unknown";
}

async function countRecent(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  scope: "ip" | "email",
  keyHash: string,
  sinceIso: string,
): Promise<number | null> {
  const { count, error } = await admin
    .from("contact_request_submissions")
    .select("id", { count: "exact", head: true })
    .eq("scope", scope)
    .eq("key_hash", keyHash)
    .gte("created_at", sinceIso);

  if (error) {
    console.warn("[contact] rate limit count:", error.message);
    return null;
  }
  return count ?? 0;
}

/**
 * Aplica los dos pisos de límite. Solo lanza ContactRateLimitError al
 * superar el piso DURO; el blando se registra y se deja pasar.
 * Si la tabla aún no existe, no bloquea el formulario.
 */
export async function enforceContactRequestRateLimit(
  req: Request,
  email: string,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const now = Date.now();
  const minuteAgo = new Date(now - 60_000).toISOString();
  const hourAgo = new Date(now - 3_600_000).toISOString();

  const checks: Array<{ scope: "ip" | "email"; value: string }> = [
    { scope: "ip", value: clientIp(req) },
    { scope: "email", value: email.trim().toLowerCase() },
  ];

  for (const check of checks) {
    const keyHash = hashKey(`${check.scope}:${check.value}`);
    const perMinute = await countRecent(admin, check.scope, keyHash, minuteAgo);
    const perHour = await countRecent(admin, check.scope, keyHash, hourAgo);
    if (perMinute == null || perHour == null) return;
    if (perMinute >= HARD_PER_MINUTE || perHour >= HARD_PER_HOUR) {
      console.warn(
        `[contact-rate-limit] ${JSON.stringify({
          level: "hard",
          scope: check.scope,
          perMinute,
          perHour,
        })}`,
      );
      throw new ContactRateLimitError();
    }
    if (perMinute >= SOFT_PER_MINUTE || perHour >= SOFT_PER_HOUR) {
      // Piso blando superado con Turnstile válido: se registra y la
      // solicitud se guarda y dispara su aviso igual que las demás.
      console.warn(
        `[contact-rate-limit] ${JSON.stringify({
          level: "soft-exceeded",
          scope: check.scope,
          perMinute,
          perHour,
          action: "allowed",
        })}`,
      );
    }
  }
}

export async function recordContactRequestSubmission(
  req: Request,
  email: string,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const rows = [
    {
      scope: "ip" as const,
      key_hash: hashKey(`ip:${clientIp(req)}`),
    },
    {
      scope: "email" as const,
      key_hash: hashKey(`email:${email.trim().toLowerCase()}`),
    },
  ];

  const { error } = await admin.from("contact_request_submissions").insert(rows);
  if (error) {
    console.warn("[contact] rate limit insert:", error.message);
    return;
  }

  const cutoff = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { error: cleanupError } = await admin
    .from("contact_request_submissions")
    .delete()
    .lt("created_at", cutoff);
  if (cleanupError) {
    console.warn("[contact] rate limit cleanup:", cleanupError.message);
  }
}
