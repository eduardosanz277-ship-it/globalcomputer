"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { formatClientError } from "@/lib/errors/format-client-error";
import { resolveClientLocale } from "@/lib/i18n/client-locale";
import type { GcCartItem } from "@/lib/store-cart";
import { useState } from "react";
import { toast } from "react-toastify";

/**
 * Descarga de la cotización formal en PDF del carrito: el servidor resuelve
 * los precios según el perfil de la sesión y devuelve el documento con los
 * importes fijos; aquí solo se dispara la descarga del archivo.
 */
export function useCartQuoteDownload(items: GcCartItem[]) {
  const { t, locale } = useI18n();
  const [quotePdfLoading, setQuotePdfLoading] = useState(false);

  async function downloadQuote() {
    if (quotePdfLoading || items.length === 0) return;
    setQuotePdfLoading(true);
    try {
      const res = await fetch("/api/cart/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((item) => ({
            productId: item.productId,
            qty: item.qty,
            ...(item.variantSku ? { variantSku: item.variantSku } : {}),
          })),
          locale: resolveClientLocale(locale),
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(data.error ?? t("storefront.cart.toastQuotePdfError"));
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const filename =
        disposition.match(/filename="([^"]+)"/)?.[1] ??
        (locale === "en" ? "quote.pdf" : "cotizacion.pdf");
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(
        formatClientError(e, t, {
          errorMessage: t("storefront.cart.toastQuotePdfError"),
        }),
      );
    } finally {
      setQuotePdfLoading(false);
    }
  }

  return { quotePdfLoading, downloadQuote };
}
