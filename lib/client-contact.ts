/**
 * Datos de contacto que el propio cliente escribió en el formulario de
 * contacto/servicios (nombre, correo, teléfono), recordados en SU
 * navegador para pre-rellenar el formulario en la próxima visita.
 *
 * Vive en localStorage como el carrito (`gc-store-cart`): es un dato
 * del dispositivo, no de la cuenta; nunca sale del navegador salvo en
 * el envío del propio formulario. Jamás se guardan contraseñas,
 * códigos ni datos de pago: solo los tres campos que el cliente
 * teclea para que le contacten.
 */

export type ClientContact = {
  name?: string;
  email?: string;
  phone?: string;
};

export const GC_CLIENT_CONTACT_STORAGE_KEY = "gc-client-contact";

const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;
const MAX_PHONE_LENGTH = 32;

function cleanField(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = value.trim().slice(0, max);
  return clean ? clean : undefined;
}

function parseClientContact(raw: unknown): ClientContact {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const contact: ClientContact = {};
  const name = cleanField(record.name, MAX_NAME_LENGTH);
  const email = cleanField(record.email, MAX_EMAIL_LENGTH);
  const phone = cleanField(record.phone, MAX_PHONE_LENGTH);
  if (name) contact.name = name;
  if (email) contact.email = email;
  if (phone) contact.phone = phone;
  return contact;
}

/** Lee los datos de contacto recordados en este navegador. */
export function readClientContact(): ClientContact {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(GC_CLIENT_CONTACT_STORAGE_KEY);
    if (!raw) return {};
    return parseClientContact(JSON.parse(raw) as unknown);
  } catch {
    return {};
  }
}

/**
 * Guarda (fusionando) los datos de contacto del cliente. Los campos
 * vacíos no pisan lo ya recordado: escribir el nombre hoy y el correo
 * mañana deja ambos guardados.
 */
export function saveClientContact(patch: {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}): void {
  if (typeof window === "undefined") return;
  try {
    const next: ClientContact = { ...readClientContact() };
    const name = cleanField(patch.name, MAX_NAME_LENGTH);
    const email = cleanField(patch.email, MAX_EMAIL_LENGTH);
    const phone = cleanField(patch.phone, MAX_PHONE_LENGTH);
    if (name) next.name = name;
    if (email) next.email = email;
    if (phone) next.phone = phone;
    if (Object.keys(next).length === 0) return;
    window.localStorage.setItem(
      GC_CLIENT_CONTACT_STORAGE_KEY,
      JSON.stringify(next),
    );
  } catch {
    // Almacenamiento no disponible (modo privado): el formulario
    // funciona igual, solo no recuerda al cliente la próxima vez.
  }
}
