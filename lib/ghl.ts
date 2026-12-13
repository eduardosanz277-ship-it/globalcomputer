import "server-only";

/**
 * Puente sitio web -> CRM GoHighLevel (ubicación de Global Computers Usa).
 *
 * Las credenciales viven SOLO en variables de entorno del servidor
 * (GHL_API_TOKEN = token de la integración privada, GHL_LOCATION_ID).
 *
 * Regla de oro: ninguna función de este módulo lanza errores. Un fallo del
 * CRM se registra con console.error y se ignora, porque jamás debe romper
 * el formulario de contacto, el registro de usuarios ni una orden.
 */

const GHL_API_BASE = "https://services.leadconnectorhq.com";
const GHL_API_VERSION = "2021-07-28";
const GHL_TIMEOUT_MS = 6000;

export type GhlContactInput = {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string | null;
  companyName?: string;
  tags: string[];
  source: string;
  note?: string;
  /** Atribución UTM de la visita, cuando el envío la trae. */
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
};

function getGhlConfig(): { token: string; locationId: string } | null {
  const token = process.env.GHL_API_TOKEN?.trim();
  const locationId = process.env.GHL_LOCATION_ID?.trim();
  if (!token || !locationId) {
    console.error(
      "[ghl] Faltan GHL_API_TOKEN o GHL_LOCATION_ID; se omite el envío al CRM.",
    );
    return null;
  }
  return { token, locationId };
}

/** Divide un nombre completo en nombre y apellidos (para los campos del CRM). */
export function splitFullName(fullName: string): {
  firstName: string;
  lastName?: string;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "" };
  if (parts.length === 1) return { firstName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

/**
 * Normaliza un teléfono de EE. UU. al formato E.164 (+1XXXXXXXXXX) que
 * espera GoHighLevel. Devuelve null si no parece un número utilizable.
 */
export function normalizePhoneForGhl(
  phone: string | null | undefined,
): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (phone.trim().startsWith("+") && digits.length >= 11) return `+${digits}`;
  return null;
}

async function ghlFetch(
  token: string,
  path: string,
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GHL_TIMEOUT_MS);
  try {
    return await fetch(`${GHL_API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        Version: GHL_API_VERSION,
        "Content-Type": "application/json",
        Accept: "application/json",
        // Cloudflare (delante de la API de GHL) bloquea por firma ciertos
        // User-Agent por defecto (error 1010); se envía uno descriptivo.
        "User-Agent":
          "GlobalComputersUsa-Web/1.0 (+https://www.globalcomputersusa.com)",
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Crea o actualiza el contacto en GoHighLevel (upsert por email/teléfono
 * dentro de la ubicación) y, si se pasa `note` y la API devuelve el id del
 * contacto, intenta agregarle la nota. Nunca lanza.
 */
export async function upsertGhlContact(input: GhlContactInput): Promise<void> {
  try {
    const config = getGhlConfig();
    if (!config) return;

    const payload: Record<string, unknown> = {
      locationId: config.locationId,
      tags: input.tags,
      source: input.source,
    };
    if (input.firstName) payload.firstName = input.firstName;
    if (input.lastName) payload.lastName = input.lastName;
    if (input.email) payload.email = input.email;
    if (input.companyName) payload.companyName = input.companyName;
    const phone = normalizePhoneForGhl(input.phone);
    if (phone) payload.phone = phone;
    // Atribución de campaña del envío (p. ej. ChatGPT Ads): viaja como
    // campos del payload con sus nombres UTM; la nota del contacto lleva
    // además las mismas líneas en texto claro, así la atribución queda
    // visible en el CRM aunque la API no indexe estos campos.
    if (input.utmSource) payload.utm_source = input.utmSource;
    if (input.utmMedium) payload.utm_medium = input.utmMedium;
    if (input.utmCampaign) payload.utm_campaign = input.utmCampaign;

    const res = await ghlFetch(config.token, "/contacts/upsert", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(
        `[ghl] upsert rechazado (${res.status}): ${detail.slice(0, 300)}`,
      );
      return;
    }

    const json = (await res.json().catch(() => null)) as {
      contact?: { id?: string };
      id?: string;
    } | null;
    const contactId = json?.contact?.id ?? json?.id;

    if (input.note && contactId) {
      try {
        const noteRes = await ghlFetch(
          config.token,
          `/contacts/${contactId}/notes`,
          { method: "POST", body: JSON.stringify({ body: input.note }) },
        );
        if (!noteRes.ok) {
          const detail = await noteRes.text().catch(() => "");
          console.error(
            `[ghl] no se pudo agregar la nota (${noteRes.status}): ${detail.slice(0, 300)}`,
          );
        }
      } catch (noteError) {
        console.error("[ghl] error agregando la nota del contacto:", noteError);
      }
    }
  } catch (error) {
    console.error("[ghl] error inesperado en upsertGhlContact:", error);
  }
}
