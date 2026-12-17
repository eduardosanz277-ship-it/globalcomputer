/**
 * Borrador persistente del cotizador «Arma tu sistema»
 * (corrección pedida por Jose en vivo, 2026-12-16 19:24: llegó al
 * final, tocó «Atrás» para corregir un dato y se le desapareció
 * todo lo llenado).
 *
 * Causa: las respuestas vivían SOLO en la memoria del componente.
 * Cualquier remontaje (recarga, navegación que cruza los árboles
 * (pub)/(main), un despliegue a mitad de sesión que invalida los
 * chunks, salir de la página con el «Volver» del sitio y regresar)
 * dejaba el asistente en cero: pérdida de datos del cliente.
 *
 * Corrección: TODAS las respuestas (y el paso actual) se guardan
 * en sessionStorage tras cada cambio y se restauran al montar.
 * sessionStorage sobrevive a recargas y a salir y volver dentro de
 * la misma pestaña, y se descarta al cerrar la pestaña: el borrador
 * no queda guardado de forma permanente en el equipo del cliente.
 * Al enviar el lead con éxito, el borrador se borra.
 *
 * Este módulo es puro (sin React ni DOM salvo el tipo) para poder
 * probarlo de forma automatizada: la ida y vuelta
 * serializar → parsear debe devolver exactamente lo llenado.
 */
import {
  EMPTY_ACCESS_DETAIL,
  EMPTY_ALARM_DETAIL,
  EMPTY_AUDIO_DETAIL,
  EMPTY_CAMERA_DETAIL,
  type AccessDetail,
  type AlarmDetail,
  type AudioSystemDetail,
  type CameraDetail,
} from "@/components/services/service-detail-options";
import type { ServiceAreaZoneValue } from "@/components/services/service-lead";
import type { ContactPropertyTypeValue } from "@/modules/site/contact-requests.schema";

export const WIZARD_DRAFT_KEY = "build-system-wizard-draft-v1";

export type WizardNeedValue = "alarmas" | "camaras" | "control-acceso" | "audio";

export const WIZARD_NEED_VALUES: readonly WizardNeedValue[] = [
  "alarmas",
  "camaras",
  "control-acceso",
  "audio",
];

/** Valores de zona válidos (espejo de SERVICE_AREA_ZONES en service-lead). */
const WIZARD_ZONE_VALUES: readonly string[] = [
  "miami-dade",
  "broward",
  "west-palm-beach",
  "cape-coral",
  "lehigh-acres",
  "outside",
];

export const WIZARD_TOTAL_STEPS = 6;

export type WizardDraft = {
  step: number;
  propertyType: ContactPropertyTypeValue | null;
  needs: WizardNeedValue[];
  cameraDetail: CameraDetail;
  alarmDetail: AlarmDetail;
  accessDetail: AccessDetail;
  audioDetail: AudioSystemDetail;
  notes: string;
  zone: ServiceAreaZoneValue | "";
  city: string;
  name: string;
  phone: string;
  email: string;
  smsConsent: boolean;
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asString(v: unknown, max = 2000): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

/** Copia solo los campos conocidos, y solo si son texto: nunca se muta el EMPTY compartido. */
function sanitizeDetail<T extends Record<string, string>>(
  empty: T,
  raw: unknown,
): T {
  const out: Record<string, string> = { ...empty };
  if (isRecord(raw)) {
    for (const key of Object.keys(empty)) {
      if (typeof raw[key] === "string") out[key] = (raw[key] as string).slice(0, 40);
    }
  }
  return out as T;
}

/**
 * El asistente en cero: paso 1 y ninguna respuesta. Es el estado al
 * que vuelve el botón «Empezar de nuevo» (pedido de Jose en vivo,
 * 2026-12-16 20:11: reentró a armar OTRO sistema y le salió todo lo
 * anterior pre-llenado, sin forma visible de empezar de cero). Los
 * detalles son COPIAS de los EMPTY compartidos: mutar el resultado
 * nunca debe tocar las constantes del módulo de opciones.
 */
export function createEmptyWizardDraft(): WizardDraft {
  return {
    step: 0,
    propertyType: null,
    needs: [],
    cameraDetail: { ...EMPTY_CAMERA_DETAIL },
    alarmDetail: { ...EMPTY_ALARM_DETAIL },
    accessDetail: { ...EMPTY_ACCESS_DETAIL },
    audioDetail: { ...EMPTY_AUDIO_DETAIL },
    notes: "",
    zone: "",
    city: "",
    name: "",
    phone: "",
    email: "",
    smsConsent: false,
  };
}

export function serializeWizardDraft(draft: WizardDraft): string {
  return JSON.stringify(draft);
}

/**
 * Parsea y valida un borrador guardado. Devuelve null si no hay
 * borrador o si su forma no es reconocible (en ese caso el
 * asistente arranca limpio, como siempre). Cada campo se valida por
 * separado: un campo corrupto no tira el resto de las respuestas.
 */
export function parseWizardDraft(raw: string | null): WizardDraft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;

  const stepRaw = typeof data.step === "number" ? Math.floor(data.step) : 0;
  const step = Math.min(Math.max(stepRaw, 0), WIZARD_TOTAL_STEPS - 1);

  const propertyType =
    data.propertyType === "residencial" || data.propertyType === "comercial"
      ? (data.propertyType as ContactPropertyTypeValue)
      : null;

  const needs: WizardNeedValue[] = Array.isArray(data.needs)
    ? WIZARD_NEED_VALUES.filter((n) =>
        (data.needs as unknown[]).includes(n),
      )
    : [];

  const zone =
    typeof data.zone === "string" && WIZARD_ZONE_VALUES.includes(data.zone)
      ? (data.zone as ServiceAreaZoneValue)
      : "";

  return {
    step,
    propertyType,
    needs,
    cameraDetail: sanitizeDetail(EMPTY_CAMERA_DETAIL, data.cameraDetail),
    alarmDetail: sanitizeDetail(EMPTY_ALARM_DETAIL, data.alarmDetail),
    accessDetail: sanitizeDetail(EMPTY_ACCESS_DETAIL, data.accessDetail),
    // Borradores viejos sin este campo caen al vacío, como los demás.
    audioDetail: sanitizeDetail(EMPTY_AUDIO_DETAIL, data.audioDetail),
    notes: asString(data.notes, 1200),
    zone,
    city: asString(data.city, 80),
    name: asString(data.name, 100),
    phone: asString(data.phone, 40),
    email: asString(data.email, 160),
    smsConsent: data.smsConsent === true,
  };
}
