/**
 * Piezas compartidas de los formularios de estimado de Servicios
 * (formulario de estimado por servicio y cotizador «Arma tu sistema»,
 * fase de mejora de Servicios aprobada por Jose el 2026-12-16).
 *
 * Ambos envían el lead al MISMO mecanismo del sitio: POST
 * /api/contact-requests, que guarda el mensaje en el panel de contactos
 * y lo puentea al CRM (GoHighLevel) con las etiquetas del servicio.
 * No hay destino nuevo: se reutiliza el esquema del formulario de
 * contacto (`contactRequestFormSchema`).
 */
import { readUtmAttribution } from "@/lib/analytics/utm";
import type {
  ContactPropertyTypeValue,
  ContactServiceValue,
} from "@/modules/site/contact-requests.schema";

/** Zonas de Florida con servicio de instalación (regla «servicio la Florida»). */
export const SERVICE_AREA_ZONES = [
  { value: "miami-dade", labelEs: "Miami-Dade", labelEn: "Miami-Dade" },
  { value: "broward", labelEs: "Broward", labelEn: "Broward" },
  {
    value: "west-palm-beach",
    labelEs: "West Palm Beach",
    labelEn: "West Palm Beach",
  },
  { value: "cape-coral", labelEs: "Cape Coral", labelEn: "Cape Coral" },
  {
    value: "lehigh-acres",
    labelEs: "Lehigh Acres",
    labelEn: "Lehigh Acres",
  },
  { value: "outside", labelEs: "", labelEn: "" },
] as const;

export type ServiceAreaZoneValue =
  (typeof SERVICE_AREA_ZONES)[number]["value"];

/** Servicio del formulario de contacto que corresponde a cada slug de servicio. */
export function serviceValueForSlug(
  slug: string | null | undefined,
): ContactServiceValue {
  switch (slug) {
    case "alarmas-de-seguridad":
      return "alarmas";
    case "instalacion-de-camaras-de-seguridad":
      return "camaras";
    case "sistema-de-control-de-acceso":
      return "control-acceso";
    case "sistemas-de-audio":
      return "audio";
    default:
      return "otro";
  }
}

/** Sistemas que el asistente «Arma tu sistema» puede preseleccionar. */
export type WizardNeedValue =
  | "alarmas"
  | "camaras"
  | "control-acceso"
  | "audio";

export const WIZARD_NEED_VALUES: readonly WizardNeedValue[] = [
  "alarmas",
  "camaras",
  "control-acceso",
  "audio",
];

export function isWizardNeedValue(
  value: string | null | undefined,
): value is WizardNeedValue {
  return (
    value != null &&
    (WIZARD_NEED_VALUES as readonly string[]).includes(value)
  );
}

/**
 * Entrada al asistente desde la página de UN servicio (agregado de
 * Jose, 2026-12-17): quien ya está dentro de, p. ej., Alarma no
 * tiene que volver a decir qué quiere armar; el enlace lleva el
 * sistema en la URL (`?sistema=alarmas`) y el asistente lo
 * preselecciona y salta el paso de elección. Los servicios sin
 * sistema propio en el asistente (servicio técnico) y las entradas
 * generales (menú, lista de servicios) van a la URL sin parámetro.
 */
export function wizardHrefForSlug(
  slug: string | null | undefined,
): string {
  const value = serviceValueForSlug(slug);
  return isWizardNeedValue(value)
    ? `/services/arma-tu-sistema?sistema=${value}`
    : "/services/arma-tu-sistema";
}

const NAME_PATTERN = /^[A-Za-zÁÉÍÓÚÜáéíóúüÑñ' -]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidLeadName(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length >= 2 && trimmed.length <= 100 && NAME_PATTERN.test(trimmed);
}

export function isValidLeadEmail(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= 160 &&
    EMAIL_PATTERN.test(trimmed) &&
    !trimmed.includes("..")
  );
}

/** Teléfono US válido: 10 dígitos (acepta un 1 inicial de país). */
export function isValidLeadPhone(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  const national =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return national.length === 10;
}

/** Quita caracteres que el esquema del servidor rechaza en asunto/mensaje. */
export function stripUnsafeChars(value: string): string {
  return value.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
}

export type ServiceLeadPayload = {
  name: string;
  email: string;
  phone: string;
  subject: string;
  service: ContactServiceValue;
  propertyType: ContactPropertyTypeValue;
  message: string;
  smsConsent: boolean;
};

export type ServiceLeadResult =
  | { ok: true }
  | { ok: false; status: number; code?: string; error?: string };

/**
 * Envía el lead a /api/contact-requests con el token de Turnstile, el
 * honeypot vacío y la atribución UTM de la visita, igual que el
 * formulario de contacto.
 */
export async function submitServiceLead(
  payload: ServiceLeadPayload,
  turnstileToken: string,
): Promise<ServiceLeadResult> {
  try {
    const response = await fetch("/api/contact-requests", {
      method: "POST",
      body: JSON.stringify({
        name: payload.name.trim(),
        email: payload.email.trim(),
        phone: payload.phone.trim() || null,
        subject: payload.subject.slice(0, 100),
        service: payload.service,
        property_type: payload.propertyType,
        message: payload.message.slice(0, 2000),
        sms_consent: payload.smsConsent,
        extra_info: "",
        cf_turnstile_response: turnstileToken,
        ...(readUtmAttribution() ?? {}),
      }),
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = (await response.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
    };
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        code: data.code,
        error: data.error,
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, status: 0, code: "NETWORK" };
  }
}
