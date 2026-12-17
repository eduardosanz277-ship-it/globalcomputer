import { createHash } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";

/**
 * Límites del formulario de contacto, en dos pisos (principio de Jose,
 * 2026-12-16: un formulario NUNCA pierde la solicitud de un cliente
 * real):
 *
 * - Piso BLANDO (1/min, 5/h por IP, por correo y por teléfono): al
 *   superarlo SOLO se registra el aviso estructurado
 *   `[contact-rate-limit]` en logs y la solicitud sigue su curso.
 *   Este módulo se invoca DESPUÉS de que el servidor ya validó el
 *   Turnstile, así que todo lo que llega aquí trae una verificación
 *   de humano válida: un cliente que reintenta (corrigió un dato,
 *   envió dos formularios seguidos, probó varias veces) jamás pierde
 *   su solicitud por el contador blando.
 * - Piso DURO por IDENTIDAD (20/min, 60/h por correo y por teléfono):
 *   es el freno de la ráfaga abusiva de una misma persona; solo ahí
 *   se responde 429.
 * - Piso DURO por IP con DIVERSIDAD (Jose, 2026-12-16 22:06): en el
 *   mostrador de la tienda TODO sale de la misma computadora (misma
 *   IP pública) para muchos clientes DISTINTOS, y ese uso legítimo
 *   no puede castigarse. La IP solo frena cuando el volumen viene
 *   concentrado en pocos clientes (ráfaga disfrazada) o cuando el
 *   volumen es absurdo en cualquier patrón:
 *     · >= 20/min o >= 60/h desde la IP con MENOS de 10 (min) o 20
 *       (hora) correos distintos en la ventana → 429.
 *     · >= 60/min o >= 240/h desde la IP → 429 siempre (techo
 *       absoluto anti-abuso).
 *   La diversidad se mide con filas extra de la misma tabla: cada
 *   envío aceptado guarda, además de su fila de IP y su fila de
 *   correo, una fila de ámbito «ip» cuyo key_hash es
 *   «hash(ip):hash(correo)», así los correos distintos de una IP
 *   se cuentan sin guardar ningún dato en claro. El contador de
 *   teléfono viaja como fila de ámbito «email» con key_hash
 *   «tel:hash(teléfono)». Esta codificación respeta el CHECK de la
 *   tabla (ámbitos 'ip'/'email', migración 20261019180000) sin
 *   tocar el esquema. Sin filas de diversidad (tráfico anterior a
 *   este cambio) la diversidad cuenta como cero: se aplica la
 *   regla anterior, que es la segura.
 *
 * La puerta principal sigue siendo el Turnstile verificado en el
 * servidor (este módulo corre después): cada envío que llega aquí
 * ya probó ser de un humano verificado.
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
const IP_ABSURD_PER_MINUTE = 60;
const IP_ABSURD_PER_HOUR = 240;
const IP_DIVERSE_PER_MINUTE = 10;
const IP_DIVERSE_PER_HOUR = 20;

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

type RateLimitScope = "ip" | "email";

async function countRecent(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  scope: RateLimitScope,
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

/** Correos distintos que enviaron desde una IP en la ventana. */
async function countDistinctEmailsFromIp(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  ipHash: string,
  sinceIso: string,
): Promise<number | null> {
  const { data, error } = await admin
    .from("contact_request_submissions")
    .select("key_hash")
    .eq("scope", "ip")
    .like("key_hash", `${ipHash}:%`)
    .gte("created_at", sinceIso)
    .limit(1000);

  if (error) {
    console.warn("[contact] rate limit distinct count:", error.message);
    return null;
  }
  return new Set((data ?? []).map((row) => row.key_hash as string)).size;
}

function logSoftExceeded(scope: string, perMinute: number, perHour: number) {
  console.warn(
    `[contact-rate-limit] ${JSON.stringify({
      level: "soft-exceeded",
      scope,
      perMinute,
      perHour,
      action: "allowed",
    })}`,
  );
}

function logHardBlocked(scope: string, perMinute: number, perHour: number) {
  console.warn(
    `[contact-rate-limit] ${JSON.stringify({
      level: "hard",
      scope,
      perMinute,
      perHour,
    })}`,
  );
}

/**
 * Aplica los dos pisos de límite. Solo lanza ContactRateLimitError
 * al superar un piso DURO; el blando se registra y se deja pasar.
 * Si la tabla aún no existe, no bloquea el formulario.
 */
export async function enforceContactRequestRateLimit(
  req: Request,
  email: string,
  phone?: string,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const now = Date.now();
  const minuteAgo = new Date(now - 60_000).toISOString();
  const hourAgo = new Date(now - 3_600_000).toISOString();

  // Pisos por IDENTIDAD (correo y teléfono): la regla histórica,
  // sin cambios. Una misma persona en ráfaga sigue frenada aquí
  // aunque escriba desde la IP de la tienda. El teléfono se cuenta
  // en el ámbito «email» con clave «tel:…» (ver la nota del CHECK).
  const identityChecks: Array<{
    label: "email" | "phone";
    scope: RateLimitScope;
    keyHash: string;
  }> = [
    {
      label: "email",
      scope: "email",
      keyHash: hashKey(`email:${email.trim().toLowerCase()}`),
    },
  ];
  const phoneDigits = (phone ?? "").replace(/\D+/g, "");
  if (phoneDigits) {
    identityChecks.push({
      label: "phone",
      scope: "email",
      keyHash: `tel:${hashKey(`phone:${phoneDigits}`)}`,
    });
  }

  for (const check of identityChecks) {
    const perMinute = await countRecent(admin, check.scope, check.keyHash, minuteAgo);
    const perHour = await countRecent(admin, check.scope, check.keyHash, hourAgo);
    if (perMinute == null || perHour == null) return;
    if (perMinute >= HARD_PER_MINUTE || perHour >= HARD_PER_HOUR) {
      logHardBlocked(check.label, perMinute, perHour);
      throw new ContactRateLimitError();
    }
    if (perMinute >= SOFT_PER_MINUTE || perHour >= SOFT_PER_HOUR) {
      logSoftExceeded(check.label, perMinute, perHour);
    }
  }

  // Piso por IP con diversidad: la tienda (muchos clientes, una
  // computadora) pasa; la ráfaga concentrada y el volumen absurdo
  // siguen frenados.
  const ip = clientIp(req);
  const ipHash = hashKey(`ip:${ip}`);
  const ipPerMinute = await countRecent(admin, "ip", ipHash, minuteAgo);
  const ipPerHour = await countRecent(admin, "ip", ipHash, hourAgo);
  if (ipPerMinute == null || ipPerHour == null) return;

  if (ipPerMinute >= SOFT_PER_MINUTE || ipPerHour >= SOFT_PER_HOUR) {
    logSoftExceeded("ip", ipPerMinute, ipPerHour);
  }

  if (
    ipPerMinute >= IP_ABSURD_PER_MINUTE ||
    ipPerHour >= IP_ABSURD_PER_HOUR
  ) {
    logHardBlocked("ip-absurd", ipPerMinute, ipPerHour);
    throw new ContactRateLimitError();
  }

  const minuteExceeded = ipPerMinute >= HARD_PER_MINUTE;
  const hourExceeded = ipPerHour >= HARD_PER_HOUR;
  if (minuteExceeded || hourExceeded) {
    let diverse = true;
    if (minuteExceeded) {
      const distinctMinute = await countDistinctEmailsFromIp(
        admin,
        ipHash,
        minuteAgo,
      );
      if (distinctMinute == null) return;
      if (distinctMinute < IP_DIVERSE_PER_MINUTE) diverse = false;
    }
    if (diverse && hourExceeded) {
      const distinctHour = await countDistinctEmailsFromIp(
        admin,
        ipHash,
        hourAgo,
      );
      if (distinctHour == null) return;
      if (distinctHour < IP_DIVERSE_PER_HOUR) diverse = false;
    }
    if (!diverse) {
      logHardBlocked("ip", ipPerMinute, ipPerHour);
      throw new ContactRateLimitError();
    }
    console.warn(
      `[contact-rate-limit] ${JSON.stringify({
        level: "hard-exceeded-diverse",
        scope: "ip",
        perMinute: ipPerMinute,
        perHour: ipPerHour,
        action: "allowed",
      })}`,
    );
  }
}

export async function recordContactRequestSubmission(
  req: Request,
  email: string,
  phone?: string,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const ipHash = hashKey(`ip:${clientIp(req)}`);
  const emailHash = hashKey(
    `email:${email.trim().toLowerCase()}`,
  );
  const rows: Array<{ scope: RateLimitScope; key_hash: string }> = [
    { scope: "ip", key_hash: ipHash },
    { scope: "email", key_hash: emailHash },
    // Fila de diversidad: permite contar los correos distintos de
    // una IP sin guardar datos en claro (ambas mitades son hashes).
    { scope: "ip", key_hash: `${ipHash}:${emailHash}` },
  ];
  const phoneDigits = (phone ?? "").replace(/\D+/g, "");
  if (phoneDigits) {
    rows.push({
      scope: "email",
      key_hash: `tel:${hashKey(`phone:${phoneDigits}`)}`,
    });
  }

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
