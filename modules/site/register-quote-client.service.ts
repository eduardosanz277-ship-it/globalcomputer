/**
 * Registro del cliente al enviar una cotización de la vía «Ya sé
 * lo que necesito» (objetivo de Jose, 2026-12-16 22:03: en el
 * mostrador, cada cotización deja al cliente REGISTRADO en el
 * sitio, con sus datos).
 *
 * NO es un sistema de cuentas nuevo: usa la maquinaria de cuentas
 * de cliente que el sitio ya tiene.
 * - El registro normal de clientes (`registerService`) exige una
 *   contraseña PROPIA del cliente (signUp con password): el
 *   personal no puede ni debe ponerla por él.
 * - El propio sitio ya resuelve ese caso en su login sin
 *   contraseña: `generateLoginEmailOtp` crea el usuario CLIENTE
 *   con `admin.auth.admin.createUser` (email confirmado, sin
 *   contraseña) y el cliente entra después con el código que el
 *   login le manda a SU correo. El alta de empresa usa el mismo
 *   patrón de creación administrada.
 * - Aquí se sigue ese patrón exacto: createUser con rol CLIENT en
 *   app_metadata y en user_metadata (nombre completo y teléfono,
 *   que el trigger `handle_new_user` vuelca al perfil), sin
 *   contraseña y sin abrir sesión en el navegador de nadie. El
 *   cliente recibe su acceso cuando él lo pide en /login, con el
 *   código a su correo, como cualquier cliente del sitio.
 * - Las cuentas de compañía NO se tocan: si el correo ya existe
 *   (cliente o empresa), no se crea ni se modifica nada.
 * - El puente al CRM es el mismo del registro normal
 *   (`upsertGhlContact`, etiqueta «registrado-web»).
 */
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { splitFullName, upsertGhlContact } from "@/lib/ghl";
import { getPublicSiteContact } from "@/lib/site-contact.server";
import { REGISTER_BUSINESS_ERROR } from "@/modules/auth/auth.errors";
import { mapAuthAdminDuplicateEmail } from "@/modules/auth/auth.repository";
import type { Locale } from "@/components/i18n/translations";

export type QuoteClientRegistration = {
  status: "created" | "exists";
};

export async function registerQuoteClient(input: {
  fullName: string;
  email: string;
  phone: string;
  locale: Locale;
}): Promise<QuoteClientRegistration> {
  const admin = createSupabaseAdminClient();
  const email = input.email.trim().toLowerCase();
  const contact = await getPublicSiteContact();

  const { error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    app_metadata: { role: "CLIENT" },
    user_metadata: {
      full_name: input.fullName.trim(),
      role: "CLIENT",
      phone: input.phone.trim(),
      locale: input.locale,
      year: String(new Date().getFullYear()),
      support_email: contact.email,
      support_phone: contact.phoneDisplay,
      support_phone_tel: contact.phoneTel,
    },
  });

  if (error) {
    const mapped = mapAuthAdminDuplicateEmail(error);
    if (mapped.message === REGISTER_BUSINESS_ERROR.DUPLICATE_EMAIL) {
      // Ya tenía cuenta (de cliente o de compañía): registrada está;
      // no se toca nada de su cuenta.
      return { status: "exists" };
    }
    throw mapped;
  }

  const { firstName, lastName } = splitFullName(input.fullName);
  await upsertGhlContact({
    firstName,
    lastName,
    email,
    phone: input.phone,
    tags: ["registrado-web"],
    source: "Sitio web - Registro de cliente",
  });

  return { status: "created" };
}
