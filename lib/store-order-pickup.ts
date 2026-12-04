/**
 * Órdenes «Recoger en tienda» (pickup) de cuentas de compañía.
 *
 * Representación con el esquema actual de `store_orders` (sin valores nuevos
 * en los CHECK de la base):
 * - `shipping_method = 'manual'` y `amount_shipping = 0` (sin envío).
 * - La fila de creación en `store_order_status_history` lleva la nota
 *   `pickup_order`; esa nota es la marca que distingue la orden de recogida
 *   de una cotización manual de envío (que siempre guarda dirección).
 * - Los estados internos son los de siempre; la interfaz muestra las
 *   etiquetas propias de recogida (ver `admin.orders.pickupStatus.*`):
 *   pending → Pendiente de confirmación, confirmed → Confirmada,
 *   processing → Pagada, shipping → Lista para recoger,
 *   completed → Recogida, cancelled → Cancelada.
 */

export const PICKUP_ORDER_HISTORY_NOTE = "pickup_order";

/** ¿El historial pertenece a una orden de recogida en tienda? */
export function isPickupOrderHistory(
  history: ReadonlyArray<{ note?: string | null }> | null | undefined,
): boolean {
  if (!history) return false;
  return history.some((row) => row.note === PICKUP_ORDER_HISTORY_NOTE);
}
