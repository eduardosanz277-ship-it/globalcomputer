"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import {
  takeReorderResult,
  type ReorderMissingReason,
  type ReorderResult,
} from "@/lib/reorder-result";
import { CheckCircle2, Info, X } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Aviso del resultado de una recompra al aterrizar en el carrito: qué
 * productos entraron (con el precio actual, que es el que muestra el
 * propio carrito) y cuáles no pudieron añadirse, con el motivo.
 */
export function ReorderResultBanner() {
  const { t } = useI18n();
  const [result, setResult] = useState<ReorderResult | null>(null);

  useEffect(() => {
    setResult(takeReorderResult());
  }, []);

  if (!result) return null;

  const reasonText = (reason: ReorderMissingReason): string => {
    switch (reason) {
      case "discontinued":
        return t("storefront.cart.reorderReasonDiscontinued");
      case "variant_unavailable":
        return t("storefront.cart.reorderReasonVariantUnavailable");
      case "unknown":
        return t("storefront.cart.reorderReasonUnknown");
      default:
        return t("storefront.cart.reorderReasonFailed");
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 sm:px-6 lg:px-8">
      <div
        role="status"
        className="relative rounded-2xl border border-primary/25 border-l-[3px] border-l-primary bg-[color-mix(in_srgb,#357fd2_6%,white)] px-4 py-3.5 shadow-sm"
      >
        <button
          type="button"
          onClick={() => setResult(null)}
          aria-label={t("storefront.cart.reorderDismiss")}
          className="absolute right-3 top-3 rounded-full p-1 text-muted-foreground transition hover:bg-primary/10 hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
        <p className="pr-8 text-sm font-semibold text-foreground">
          {t("storefront.cart.reorderResultTitle").replace(
            "{order}",
            result.orderNumber,
          )}
        </p>
        {result.added.length > 0 ? (
          <div className="mt-2 space-y-1">
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-emerald-600"
                aria-hidden
              />
              {t("storefront.cart.reorderResultIntro")}
            </p>
            <ul className="space-y-0.5 pl-6 text-sm text-foreground">
              {result.added.map((entry, idx) => (
                <li key={`${entry.name}-${idx}`}>
                  {entry.name} × {entry.qty}
                  {entry.qty < entry.requestedQty ? (
                    <span className="text-muted-foreground">
                      {" "}
                      (
                      {t("storefront.cart.reorderAdjusted").replace(
                        "{qty}",
                        String(entry.qty),
                      )}
                      )
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {result.missing.length > 0 ? (
          <div className="mt-2 space-y-1">
            <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              {t("storefront.cart.reorderMissingTitle")}
            </p>
            <ul className="space-y-0.5 pl-6 text-sm text-muted-foreground">
              {result.missing.map((entry, idx) => (
                <li key={`${entry.name}-${idx}`}>
                  {entry.name} — {reasonText(entry.reason)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
