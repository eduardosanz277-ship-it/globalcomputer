/**
 * Horario laboral público del negocio, el que el propio negocio publica en
 * su ficha de Google y en las páginas legales del sitio: lunes a viernes,
 * 8:00 AM a 5:00 PM, hora de Miami (America/New_York). Sábado y domingo
 * cerrado (ver SITE_CONTACT_SUPPORT_HOURS en lib/site.ts).
 *
 * Única fuente de verdad para las superficies que dependen del horario.
 * Hoy la usa el botón «Hablar con un asesor» (components/marketing/
 * AdvisorCallButton.tsx): dentro del horario el toque abre la llamada,
 * fuera del horario muestra el aviso de fuera de horario (orden de Jose,
 * 2026-12-01: que no salgan llamadas después de las 5 PM).
 */
export const BUSINESS_TIME_ZONE = "America/New_York";
/** Hora de apertura (0-23) en America/New_York. */
export const BUSINESS_OPEN_HOUR = 8;
/** Hora de cierre (0-23) en America/New_York: a las 17:00 ya está cerrado. */
export const BUSINESS_CLOSE_HOUR = 17;

/**
 * ¿El instante dado cae dentro del horario laboral?
 * Se evalúa siempre en America/New_York, sin importar la zona del visitante.
 */
export function isWithinBusinessHours(instant: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIME_ZONE,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";
  const weekday = part("weekday");
  if (weekday === "Sat" || weekday === "Sun") return false;
  const minutesOfDay = Number(part("hour")) * 60 + Number(part("minute"));
  return (
    minutesOfDay >= BUSINESS_OPEN_HOUR * 60 &&
    minutesOfDay < BUSINESS_CLOSE_HOUR * 60
  );
}
