/**
 * Cuenta especial del personal (orden de Jose, 2026-12-16 22:25–22:59).
 *
 * Piezas puras del modo «actuando por el cliente»:
 *
 * - El rol del personal se resuelve SOLO desde `app_metadata.role` de
 *   Supabase Auth. `app_metadata` únicamente la puede escribir la Admin
 *   API (service role): ningún registro, login, edición de perfil ni
 *   flujo del sitio puede crearla ni elevar una cuenta a personal.
 *   `user_metadata` NO se usa jamás para esto, porque el propio usuario
 *   la puede editar y sería una vía de auto-elevación.
 * - El modo «actuar por» viaja en una cookie httpOnly cuyo valor ata
 *   el cliente elegido al empleado concreto (`targetId:staffId`): si el
 *   id del empleado no coincide con la sesión real, la cookie no vale.
 */

export const STAFF_ACT_AS_COOKIE = "gc_staff_act_as";

/** ¿El usuario de Auth es personal de la tienda? Solo `app_metadata` manda. */
export function isStaffAppMetadata(
  appMetadata: Record<string, unknown> | null | undefined,
): boolean {
  return appMetadata?.role === "STAFF";
}

export function formatActAsCookieValue(targetId: string, staffId: string): string {
  return `${targetId}:${staffId}`;
}

/**
 * Devuelve el id del cliente si la cookie es válida para ESTE empleado;
 * en cualquier otro caso, null (cookie ajena, manipulada o sin formato).
 */
export function parseActAsCookieValue(
  raw: string | null | undefined,
  staffId: string,
): string | null {
  if (!raw) return null;
  const [targetId, ownerId, extra] = raw.split(":");
  if (!targetId || !ownerId || extra !== undefined) return null;
  if (ownerId !== staffId) return null;
  if (targetId === staffId) return null;
  return targetId;
}
