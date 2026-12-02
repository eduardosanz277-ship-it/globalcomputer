/**
 * Nombre comercial del sitio (marketing, admin, metadatos).
 * MARCA FIJA: nunca se traduce ni pasa por i18n; se lee igual en ES y EN
 * (orden de Jose, 2026-11-30). Al renderizarlo como texto visible, el
 * elemento lleva translate="no" y clase notranslate para que tampoco lo
 * toque el traductor automático del navegador.
 */
export const SITE_BRAND_NAME = "Global Computers USA";

/** Contacto público (footer, /contact, etc.). Fallback si falta `support_address` en app_config. */
export const SITE_CONTACT_ADDRESS = "11629 SW 216th St, Miami, FL 33170";
export const SITE_CONTACT_PHONE_DISPLAY = "+1 (786) 395-1076";
/** Para enlaces `tel:` (E.164 sin espacios). */
export const SITE_CONTACT_PHONE_TEL = "+17863951076";
/** WhatsApp público del negocio (mismo número de ventas; también lo usa el header). */
export const SITE_CONTACT_WHATSAPP_URL = "https://wa.me/17863951076";
export const SITE_CONTACT_EMAIL = "globalcomputer1024@gmail.com";
export const SITE_CONTACT_SUPPORT_HOURS = "Lun–Vie: 8 AM – 5 PM (hora de Miami)";

export type PublicSiteContact = {
  address: string;
  email: string;
  phoneDisplay: string;
  phoneTel: string;
};

export function siteContactMapsUrl(address: string = SITE_CONTACT_ADDRESS): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}
