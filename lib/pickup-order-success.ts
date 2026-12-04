/** sessionStorage: número de pedido tras crear una orden de recogida. */
export const GC_PICKUP_ORDER_NUMBER_KEY = "gc_pickup_order_number";

/** Guarda el nº de orden y navega a la confirmación de recogida. */
export function redirectAfterPickupOrderSuccess(orderNumber?: string | null) {
  const trimmed = orderNumber?.trim();
  try {
    if (trimmed) {
      sessionStorage.setItem(GC_PICKUP_ORDER_NUMBER_KEY, trimmed);
    }
  } catch {
    /* ignore quota / private mode */
  }
  window.location.assign("/cart/pickup-success");
}
