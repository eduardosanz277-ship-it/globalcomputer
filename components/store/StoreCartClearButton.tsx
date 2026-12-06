"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { formatClientError } from "@/lib/errors/format-client-error";
import { gcCartClear } from "@/lib/store-cart";
import { cn } from "@/utils/cn";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "react-toastify";

/**
 * Control discreto para vaciar todo el carrito de una vez, con confirmación
 * en línea (sin diálogos). Peso visual bajo a propósito: nunca compite con
 * las acciones principales del resumen (Pagar / Ver carrito). El borrado
 * individual por artículo vive en cada línea y no se toca aquí.
 */
export function StoreCartClearButton({
  runCartMutation,
  className,
}: {
  runCartMutation: (fn: () => Promise<void>) => Promise<void>;
  className?: string;
}) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);

  async function handleConfirm() {
    setClearing(true);
    try {
      await runCartMutation(() => gcCartClear());
      setConfirming(false);
    } catch (error) {
      toast.error(
        formatClientError(error, t, {
          errorMessage: t("storefront.cart.toastUpdateError"),
        }),
      );
    } finally {
      setClearing(false);
    }
  }

  if (confirming) {
    return (
      <div
        className={cn("flex items-center gap-2.5 text-xs", className)}
        role="group"
        aria-label={t("storefront.cart.clearCart")}
      >
        <span className="text-muted-foreground">
          {t("storefront.cart.clearCartConfirm")}
        </span>
        <button
          type="button"
          disabled={clearing}
          onClick={() => void handleConfirm()}
          className="inline-flex h-6 items-center rounded-full bg-destructive/10 px-2.5 text-[11px] font-semibold text-destructive transition-colors hover:bg-destructive/20 disabled:opacity-50"
        >
          {t("storefront.cart.clearCartConfirmAction")}
        </button>
        <button
          type="button"
          disabled={clearing}
          onClick={() => setConfirming(false)}
          className="inline-flex h-6 items-center rounded-full border border-border bg-muted/60 px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
        >
          {t("storefront.cart.clearCartCancel")}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setConfirming(true)}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-muted/60 px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
        className,
      )}
    >
      <Trash2 className="h-3.5 w-3.5" aria-hidden />
      {t("storefront.cart.clearCart")}
    </button>
  );
}
