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

/**
 * Pago por Shopify de una orden de recogida (corrección de Jose, 2026-12-04:
 * el canal de pago es Shopify para todos, también para compañías a su
 * precio de compañía).
 *
 * Al confirmar la orden, el puente de pago (programa
 * `puente_pago_recogida.py`, en esta VM) crea una orden borrador en Shopify
 * con el precio de compañía exacto por línea (`priceOverride`) y guarda el
 * enlace de pago en la nota de la fila «confirmed» del historial con el
 * prefijo `shopify_payment_link:` seguido de un JSON compacto
 * `{ d: <gid del borrador>, u: <invoiceUrl> }`. Las notas no se muestran en
 * las líneas de tiempo (solo se ven estado, fecha y autor), así que la nota
 * actúa como registro interno, igual que la marca `pickup_order`.
 *
 * Cuando Shopify confirma el pago (autorizado o pagado, con la captura
 * manual vigente), el puente avanza la orden a «processing» (Pagada) y la
 * fila de ese cambio lleva la nota `shopify_payment_confirmed`.
 */
export const SHOPIFY_PAYMENT_LINK_NOTE_PREFIX = "shopify_payment_link:";
export const SHOPIFY_PAYMENT_CONFIRMED_NOTE = "shopify_payment_confirmed";

export type ShopifyPickupPaymentLink = {
  draftOrderId: string;
  invoiceUrl: string;
};

/** Extrae el enlace de pago de Shopify de una nota de historial, si es esa. */
export function parseShopifyPaymentLinkNote(
  note: string | null | undefined,
): ShopifyPickupPaymentLink | null {
  if (!note || !note.startsWith(SHOPIFY_PAYMENT_LINK_NOTE_PREFIX)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      note.slice(SHOPIFY_PAYMENT_LINK_NOTE_PREFIX.length),
    ) as { d?: unknown; u?: unknown };
    const draftOrderId = typeof parsed.d === "string" ? parsed.d : "";
    const invoiceUrl = typeof parsed.u === "string" ? parsed.u : "";
    if (!draftOrderId || !invoiceUrl) return null;
    return { draftOrderId, invoiceUrl };
  } catch {
    return null;
  }
}

/** Enlace de pago de Shopify guardado en el historial de la orden, si existe. */
export function extractShopifyPaymentLink(
  history: ReadonlyArray<{ note?: string | null }> | null | undefined,
): ShopifyPickupPaymentLink | null {
  if (!history) return null;
  for (const row of history) {
    const link = parseShopifyPaymentLinkNote(row.note);
    if (link) return link;
  }
  return null;
}

/** ¿El pago de Shopify de esta recogida ya se confirmó (nota del puente)? */
export function hasShopifyPaymentConfirmed(
  history: ReadonlyArray<{ note?: string | null }> | null | undefined,
): boolean {
  if (!history) return false;
  return history.some((row) => row.note === SHOPIFY_PAYMENT_CONFIRMED_NOTE);
}
