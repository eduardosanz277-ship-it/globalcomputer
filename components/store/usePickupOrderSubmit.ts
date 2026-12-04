"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { resolveClientLocale } from "@/lib/i18n/client-locale";
import { redirectAfterPickupOrderSuccess } from "@/lib/pickup-order-success";
import { formatClientError } from "@/lib/errors/format-client-error";
import { gcCartClear, type GcCartItem } from "@/lib/store-cart";
import { useState } from "react";
import { toast } from "react-toastify";

/** Envío de la orden «Recoger en tienda» (compañía, sin pago). */
export function usePickupOrderSubmit(items: GcCartItem[]) {
  const { t, locale } = useI18n();
  const [pickupLoading, setPickupLoading] = useState(false);

  async function submitPickupOrder() {
    if (pickupLoading || items.length === 0) return;
    setPickupLoading(true);
    try {
      const res = await fetch("/api/site-orders/pickup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((item) => ({
            productId: item.productId,
            qty: item.qty,
          })),
          locale: resolveClientLocale(locale),
        }),
      });
      const data = (await res.json()) as {
        order?: { order_number?: string };
        error?: string;
      };
      if (!res.ok || !data.order) {
        throw new Error(data.error ?? t("storefront.cart.toastPickupOrderError"));
      }

      await gcCartClear();
      redirectAfterPickupOrderSuccess(data.order.order_number);
    } catch (e) {
      toast.error(
        formatClientError(e, t, {
          errorMessage: t("storefront.cart.toastPickupOrderError"),
        }),
      );
      setPickupLoading(false);
    }
  }

  return { pickupLoading, submitPickupOrder };
}
