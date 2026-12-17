import { z } from "zod";
import {
  US_PHONE_DIGIT_COUNT,
  isValidUsPhoneNumber,
} from "@/modules/auth/auth.schema";

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_MESSAGE_URLS = 2;

// Campo honeypot oculto. Usamos un nombre poco común para reducir autofill.
export const CONTACT_HONEYPOT_FIELD = "extra_info";

// Servicio que busca el cliente (selector obligatorio del formulario).
// `tag` es la etiqueta que recibe el contacto en el CRM por ese servicio.
export const CONTACT_SERVICE_OPTIONS = [
  {
    value: "camaras",
    tag: "servicio-camaras",
    labelEs: "Cámaras de seguridad",
    labelEn: "Security cameras",
  },
  {
    value: "alarmas",
    tag: "servicio-alarmas",
    labelEs: "Alarmas",
    labelEn: "Alarm systems",
  },
  {
    value: "control-acceso",
    tag: "servicio-control-acceso",
    labelEs: "Control de acceso",
    labelEn: "Access control",
  },
  {
    value: "audio",
    tag: "servicio-audio",
    labelEs: "Sistemas de audio",
    labelEn: "Audio systems",
  },
  { value: "otro", tag: "servicio-otro", labelEs: "Otro", labelEn: "Other" },
] as const;

export type ContactServiceValue =
  (typeof CONTACT_SERVICE_OPTIONS)[number]["value"];

export function getContactServiceOption(value: string | undefined | null) {
  return CONTACT_SERVICE_OPTIONS.find((option) => option.value === value);
}

// Tipo de propiedad del cliente (selector obligatorio del formulario).
export const CONTACT_PROPERTY_TYPE_OPTIONS = [
  {
    value: "residencial",
    tag: "tipo-residencial",
    labelEs: "Residencial",
    labelEn: "Residential",
  },
  {
    value: "comercial",
    tag: "tipo-comercial",
    labelEs: "Comercial",
    labelEn: "Commercial",
  },
] as const;

export type ContactPropertyTypeValue =
  (typeof CONTACT_PROPERTY_TYPE_OPTIONS)[number]["value"];

export function getContactPropertyTypeOption(
  value: string | undefined | null,
) {
  return CONTACT_PROPERTY_TYPE_OPTIONS.find(
    (option) => option.value === value,
  );
}

export type ContactRequestFormMessages = {
  nameRequired: string;
  nameMin: string;
  nameMax: string;
  nameChars: string;
  emailRequired: string;
  emailInvalid: string;
  emailMax: string;
  phoneChars: string;
  phoneInvalid: string;
  phoneMax: string;
  subjectRequired: string;
  subjectMin: string;
  subjectMax: string;
  subjectChars?: string;
  serviceRequired: string;
  propertyTypeRequired: string;
  messageRequired: string;
  messageMin: string;
  messageMax: string;
  messageChars?: string;
  messageLinks: string;
};

const DEFAULT_MESSAGES: ContactRequestFormMessages = {
  nameRequired: "El nombre es obligatorio",
  nameMin: "El nombre debe tener al menos 2 caracteres",
  nameMax: "Máximo 100 caracteres",
  nameChars:
    "El nombre solo puede incluir letras, espacios, guiones y apóstrofes (sin números ni símbolos especiales).",
  emailRequired: "El correo es obligatorio",
  emailInvalid: "Introduce un correo válido",
  emailMax: "Máximo 160 caracteres",
  phoneChars:
    "El teléfono solo puede incluir dígitos, espacios, paréntesis, signo + y guiones.",
  phoneInvalid: "El teléfono de Estados Unidos debe tener 10 dígitos",
  phoneMax: "Máximo 40 caracteres",
  subjectRequired: "El asunto es obligatorio",
  subjectMin: "El asunto debe tener al menos 3 caracteres",
  subjectMax: "Máximo 150 caracteres",
  subjectChars:
    "El asunto solo puede incluir letras, números, espacios y signos de puntuación básicos.",
  serviceRequired: "Selecciona un servicio",
  propertyTypeRequired: "Selecciona el tipo de propiedad",
  messageRequired: "El mensaje es obligatorio",
  messageMin: "El mensaje debe tener al menos 10 caracteres",
  messageMax: "Máximo 2000 caracteres",
  messageChars:
    "El mensaje no puede incluir los caracteres < o > ni fragmentos de código.",
  messageLinks: "El mensaje no puede incluir tantos enlaces",
};

function cleanText(value: string): string {
  return value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
}

/** Solo dígitos y formato visual (+, -, espacios, paréntesis); limpia el resto. */
function cleanPhone(value: string): string {
  return value
    .replace(CONTROL_CHARS, "")
    .replace(/[^\d()+\s-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * NANP: quien escribe su teléfono con el código de país (17869351076,
 * +1 (786) 935-1076) está dando un número válido de 10 dígitos con un 1
 * delante. El cliente de los formularios acepta ese 1 inicial
 * (isValidLeadPhone), así que el servidor normaliza igual en vez de
 * rechazar: se conserva solo el número nacional. Sin esta normalización
 * el endpoint respondía 400 a clientes reales (falla del asistente
 * «Arma tu sistema» grabada por Jose el 2026-12-16).
 */
function normalizeNanpPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    return digits.slice(1);
  }
  return value;
}

function cleanMultiline(value: string): string {
  return value
    .replace(CONTROL_CHARS, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function countUrlSchemes(value: string): number {
  return (value.match(/https?:\/\//gi) ?? []).length;
}

// Letras (incluyendo acentos y ñ), números, espacios y puntuación básica . , ? ! : ;
function isValidSubject(value: string): boolean {
  const trimmed = cleanText(value);
  if (!trimmed) return false;
  return /^[A-Za-zÁÉÍÓÚÜáéíóúüÑñ0-9 .,?!:;'-]+$/.test(trimmed);
}

// Letras (incluyendo acentos y ñ), espacios, guiones y apóstrofes.
function isValidContactName(value: string): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^[A-Za-zÁÉÍÓÚÜáéíóúüÑñ' -]+$/.test(trimmed);
}

function textField(opts: {
  required: string;
  min: string;
  max: string;
  minLen: number;
  maxLen: number;
}) {
  return z
    .string()
    .max(opts.maxLen, opts.max)
    .transform(cleanText)
    .refine((s) => s.length > 0, opts.required)
    .refine((s) => s.length >= opts.minLen, opts.min);
}

export function createContactRequestFormSchema(
  messages: ContactRequestFormMessages = DEFAULT_MESSAGES,
) {
  return z.object({
    name: textField({
      required: messages.nameRequired,
      min: messages.nameMin,
      max: messages.nameMax,
      minLen: 2,
      maxLen: 100,
    }).refine((s) => isValidContactName(s), messages.nameChars),
    email: z
      .string()
      .max(160, messages.emailMax)
      .transform((s) => cleanText(s).toLowerCase())
      .refine((s) => s.length > 0, messages.emailRequired)
      .refine(
        (s) => EMAIL_PATTERN.test(s) && !s.includes("..") && z.string().email().safeParse(s).success,
        messages.emailInvalid,
      ),
    phone: z
      // Acepta string o null (el form envía null cuando el campo queda vacío tras el transform)
      .preprocess(
        (v) => (v === null || v === undefined ? "" : String(v)),
        z
          .string()
          .max(40, messages.phoneMax)
          .refine(
            (raw) => /^[\d()+\s-]*$/.test(raw.replace(CONTROL_CHARS, "")),
            messages.phoneChars,
          )
          .transform(cleanPhone)
          .transform(normalizeNanpPhone)
          // Solo valida formato si se proporcionó un valor
          .refine(
            (s) => s.length === 0 || isValidUsPhoneNumber(s),
            messages.phoneInvalid,
          )
          .transform((s) => (s.length === 0 ? null : s)),
      ),
    subject: textField({
      required: messages.subjectRequired,
      min: messages.subjectMin,
      max: messages.subjectMax,
      minLen: 5,
      maxLen: 100,
    }).refine((s) => isValidSubject(s), messages.subjectChars ?? messages.subjectMax),
    service: z.enum(
      CONTACT_SERVICE_OPTIONS.map((option) => option.value) as [
        ContactServiceValue,
        ...ContactServiceValue[],
      ],
      { errorMap: () => ({ message: messages.serviceRequired }) },
    ),
    property_type: z.enum(
      CONTACT_PROPERTY_TYPE_OPTIONS.map((option) => option.value) as [
        ContactPropertyTypeValue,
        ...ContactPropertyTypeValue[],
      ],
      { errorMap: () => ({ message: messages.propertyTypeRequired }) },
    ),
    message: z
      .string()
      .max(2000, messages.messageMax)
      .transform(cleanMultiline)
      .refine((s) => s.length > 0, messages.messageRequired)
      .refine((s) => s.length >= 10, messages.messageMin)
      .refine((s) => !/[<>]/.test(s), messages.messageChars ?? messages.messageMax)
      .refine((s) => countUrlSchemes(s) <= MAX_MESSAGE_URLS, messages.messageLinks),
    sms_consent: z.boolean().optional().default(false),
    [CONTACT_HONEYPOT_FIELD]: z.string().max(200).optional().default(""),
  });
}

export const contactRequestFormSchema = createContactRequestFormSchema();

export type ContactRequestFormValues = z.infer<typeof contactRequestFormSchema>;

export function isContactHoneypotFilled(
  value: ContactRequestFormValues[typeof CONTACT_HONEYPOT_FIELD],
): boolean {
  return Boolean(value?.trim());
}

export { US_PHONE_DIGIT_COUNT };
