"use client";

import { reconcilePendingCheckout } from "@/lib/pending-checkout";
import { useEffect } from "react";

/**
 * Al cargar cualquier página, si quedó un checkout de Shopify pendiente de
 * reconciliar, comprueba si la compra se completó y limpia del carrito
 * local las líneas compradas. No renderiza nada.
 */
export function PendingCheckoutReconciler() {
  useEffect(() => {
    void reconcilePendingCheckout();
  }, []);
  return null;
}
