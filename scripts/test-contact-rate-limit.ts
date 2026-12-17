/**
 * Prueba por ejecución del rate limit de /api/contact-requests
 * tras la regla de diversidad por IP (Jose, 2026-12-16 22:06):
 * el mostrador de la tienda (una IP, muchos clientes distintos)
 * pasa; la ráfaga de un mismo correo y el volumen absurdo siguen
 * frenados. Corre contra la tabla real `contact_request_submissions`
 * con IPs de documentación (203.0.113.0/24, 198.51.100.0/24) y
 * correos @example.test, y BORRA todas sus filas al terminar.
 *
 * Correr: node --import /tmp/wiztest/register.mjs scripts/test-contact-rate-limit.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

// Entorno de Supabase desde .env.production.local (valores entre
// comillas en este repo: se limpian al parsear), ANTES de importar
// los módulos que crean clientes.
const envPath = path.join(process.cwd(), ".env.production.local");
for (const line of readFileSync(envPath, "utf8").split("\n")) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (!match) continue;
  const [, key, raw] = match;
  if (process.env[key]) continue;
  process.env[key] = raw.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
}

const { enforceContactRequestRateLimit, recordContactRequestSubmission, ContactRateLimitError } =
  await import("@/modules/site/contact-request-rate-limit");
const { createSupabaseAdminClient } = await import("@/lib/supabaseAdmin");

let failures = 0;
function check(label: string, condition: boolean, detail?: string) {
  if (condition) console.log(`  ok  ${label}`);
  else {
    failures += 1;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const reqFrom = (ip: string) =>
  new Request("https://example.test/api/contact-requests", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
  });

const IP_COUNTER = "203.0.113.10"; // mostrador: muchos clientes distintos
const IP_BURST = "198.51.100.20"; // ráfaga de un mismo correo
const IP_CONCENTRATED = "203.0.113.30"; // volumen concentrado en 2 correos
const IP_ABSURD = "198.51.100.40"; // volumen absurdo diverso
const allIps = [IP_COUNTER, IP_BURST, IP_CONCENTRATED, IP_ABSURD];
const allEmails: string[] = [];
const email = (tag: string, n: number) => {
  const e = `rl-${tag}-${n}@example.test`;
  allEmails.push(e);
  return e;
};

// enforce es de solo lectura (no consume cuota): ante un fallo de
// red transitorio hacia Supabase el módulo abre la puerta (su
// comportamiento histórico documentado), así que las aserciones se
// reintentan hasta 4 veces para medir la REGLA, no la red.
async function expectBlocked(label: string, ip: string, mail: string) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      await enforceContactRequestRateLimit(reqFrom(ip), mail);
    } catch (error) {
      check(label, error instanceof ContactRateLimitError, String(error));
      return;
    }
    if (attempt < 4) {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  check(label, false, "enforce NO lanzó en 4 intentos");
}
async function expectAllowed(label: string, ip: string, mail: string) {
  try {
    await enforceContactRequestRateLimit(reqFrom(ip), mail);
    check(label, true);
  } catch (error) {
    check(label, false, String(error));
  }
}

const admin = createSupabaseAdminClient();
async function cleanup() {
  const hashes: string[] = [];
  for (const ip of allIps) hashes.push(hash(`ip:${ip}`));
  for (const e of allEmails) hashes.push(hash(`email:${e}`));
  for (const ip of allIps) {
    await admin
      .from("contact_request_submissions")
      .delete()
      .like("key_hash", `${hash(`ip:${ip}`)}:%`);
  }
  await admin.from("contact_request_submissions").delete().in("key_hash", hashes);
}

try {
  console.log("== A: mostrador (una IP, 25 clientes distintos en un minuto) ==");
  for (let n = 1; n <= 25; n += 1) {
    await recordContactRequestSubmission(reqFrom(IP_COUNTER), email("counter", n));
  }
  await expectAllowed(
    "el cliente 26 desde la misma IP NO se bloquea (diversidad)",
    IP_COUNTER,
    email("counter", 26),
  );

  console.log("== B: ráfaga del mismo correo (20 en un minuto) ==");
  const burstMail = email("burst", 1);
  for (let n = 0; n < 20; n += 1) {
    await recordContactRequestSubmission(reqFrom(IP_BURST), burstMail);
  }
  await expectBlocked(
    "el envío 21 del MISMO correo sí se frena (piso duro por correo)",
    IP_BURST,
    burstMail,
  );

  console.log("== C: IP con volumen concentrado en solo 2 correos ==");
  const c1 = email("conc", 1);
  const c2 = email("conc", 2);
  for (let n = 0; n < 10; n += 1) {
    await recordContactRequestSubmission(reqFrom(IP_CONCENTRATED), c1);
    await recordContactRequestSubmission(reqFrom(IP_CONCENTRATED), c2);
  }
  await expectBlocked(
    "un tercer correo desde esa IP también se frena (sin diversidad)",
    IP_CONCENTRATED,
    email("conc", 3),
  );

  console.log("== D: volumen absurdo diverso (60 en un minuto) ==");
  const now = new Date().toISOString();
  const rows: Array<{ scope: string; key_hash: string; created_at: string }> = [];
  for (let n = 1; n <= 60; n += 1) {
    const e = email("absurd", n);
    const ipH = hash(`ip:${IP_ABSURD}`);
    const emH = hash(`email:${e}`);
    rows.push(
      { scope: "ip", key_hash: ipH, created_at: now },
      { scope: "email", key_hash: emH, created_at: now },
      { scope: "ip", key_hash: `${ipH}:${emH}`, created_at: now },
    );
  }
  const { error: seedError } = await admin
    .from("contact_request_submissions")
    .insert(rows);
  if (seedError) throw seedError;
  await expectBlocked(
    "el envío 61 se frena por el techo absoluto (60/min por IP)",
    IP_ABSURD,
    email("absurd", 61),
  );

  console.log("== E: un cliente normal no se ve afectado ==");
  await expectAllowed(
    "primer envío de un cliente cualquiera pasa",
    "192.0.2.55",
    email("normal", 1),
  );
} finally {
  await cleanup();
  console.log("Limpieza: filas de la prueba borradas.");
}

console.log(
  failures === 0 ? "\nTODAS LAS PRUEBAS PASARON" : `\n${failures} PRUEBA(S) FALLARON`,
);
process.exit(failures === 0 ? 0 : 1);
