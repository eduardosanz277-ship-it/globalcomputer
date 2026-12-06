/**
 * Códigos ZIP de Florida (regla de Jose: «Venta USA completa, servicio la
 * Florida»). Los ZIP de Florida ocupan los prefijos 320–349, salvo 340,
 * que es APO AA (correo militar), no una zona física de Florida.
 */
const FLORIDA_ZIP_PREFIX_MIN = 320;
const FLORIDA_ZIP_PREFIX_MAX = 349;
const APO_PREFIX = 340;

/** ZIP de Key Largo, con política propia de instalación (ver abajo). */
export const KEY_LARGO_ZIP = "33037";

/**
 * Normaliza lo que escribe el cliente a un ZIP de 5 dígitos.
 * Acepta ZIP+4 («33170-1234» o «331701234») y devuelve los primeros 5.
 * Devuelve null si no hay un ZIP válido de 5 dígitos.
 */
export function normalizeUsZip(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 5) return digits;
  if (digits.length === 9) return digits.slice(0, 5);
  return null;
}

/** ¿El ZIP de 5 dígitos pertenece físicamente a Florida? */
export function isFloridaZip(zip5: string): boolean {
  const prefix = Number.parseInt(zip5.slice(0, 3), 10);
  if (Number.isNaN(prefix)) return false;
  if (prefix === APO_PREFIX) return false;
  return prefix >= FLORIDA_ZIP_PREFIX_MIN && prefix <= FLORIDA_ZIP_PREFIX_MAX;
}

/** Key Largo: allí solo se instalan sistemas de 8 cámaras en adelante. */
export function isKeyLargoZip(zip5: string): boolean {
  return zip5 === KEY_LARGO_ZIP;
}
