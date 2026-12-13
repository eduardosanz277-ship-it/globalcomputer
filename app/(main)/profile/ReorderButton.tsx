"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { formatClientError } from "@/lib/errors/format-client-error";
import {
  saveReorderResult,
  type ReorderMissingReason,
  type ReorderResult,
} from "@/lib/reorder-result";
import {
  gcCartAddProduct,
  gcCartClear,
  gcCartRead,
} from "@/lib/store-cart";
import { cn } from "@/utils/cn";
import { Loader2, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "react-toastify";

type ReorderApiLine = {
  productId: string;
  name: string;
  qty: number;
  variantSku?: string;
  variantOptions?: Record<string, string>;
};

type ReorderApiUnavailable = {
  name: string;
  reason: "discontinued" | "variant_unavailable" | "unknown";
};

/**
 * «Volver a pedir»: reconstruye el carrito con los productos de un pedido
 * pasado. El servidor valida cada línea contra el catálogo vivo; las que
 * siguen disponibles se añaden con el precio ACTUAL (lo resuelve el
 * carrito, nunca el precio del pedido viejo) y al terminar el cliente
 * queda en el carrito con el aviso de qué entró y qué no.
 */
export function ReorderButton({
  orderId,
  className,
}: {
  orderId: string;
  className?: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleReorder() {
    if (pending) return;
    setPending(true);
    try {
      const res = await fetch("/api/profile/orders/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        orderNumber?: string;
        lines?: ReorderApiLine[];
        unavailable?: ReorderApiUnavailable[];
        error?: string;
      };
      if (!res.ok || !data.orderNumber) {
        throw new Error(data.error ?? t("profile.toastReorderError"));
      }

      const lines = data.lines ?? [];
      const missing: ReorderResult["missing"] = (
        data.unavailable ?? []
      ).map((entry) => ({
        name: entry.name,
        reason: entry.reason as ReorderMissingReason,
      }));

      if (lines.length === 0) {
        // Nada del pedido sigue disponible: se avisa sin tocar el carrito
        // ni sacar al cliente de su cuenta.
        toast.info(t("profile.toastReorderUnavailable"));
        setPending(false);
        return;
      }

      await gcCartClear();
      for (const line of lines) {
        try {
          await gcCartAddProduct(
            line.productId,
            line.qty,
            line.variantSku
              ? { sku: line.variantSku, options: line.variantOptions ?? {} }
              : undefined,
            { notifyAdded: false },
          );
        } catch {
          missing.push({ name: line.name, reason: "failed" });
        }
      }

      const cartNow = gcCartRead();
      const added: ReorderResult["added"] = [];
      for (const line of lines) {
        const inCart = cartNow.find(
          (item) =>
            item.productId === line.productId &&
            (item.variantSku ?? undefined) === (line.variantSku ?? undefined),
        );
        if (inCart) {
          added.push({
            name: line.name,
            qty: inCart.qty,
            requestedQty: line.qty,
          });
        } else if (!missing.some((m) => m.name === line.name)) {
          // La reserva lo dejó fuera (p. ej. sin stock): cuenta como no añadido.
          missing.push({ name: line.name, reason: "failed" });
        }
      }

      saveReorderResult({ orderNumber: data.orderNumber, added, missing });
      router.push("/cart");
    } catch (e) {
      toast.error(
        formatClientError(e, t, {
          errorMessage: t("profile.toastReorderError"),
        }),
      );
      setPending(false);
    }
  }

  return (
    <Button
      size="sm"
      variant="outline"
      type="button"
      className={cn(
        "h-8 rounded-full border-border/80 bg-background px-3 text-xs font-medium text-foreground shadow-sm transition hover:border-primary/40 hover:bg-primary/[0.06] hover:text-primary",
        className,
      )}
      disabled={pending}
      onClick={() => void handleReorder()}
    >
      {pending ? (
        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
      ) : (
        <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
      )}
      {pending ? t("profile.reorderPending") : t("profile.reorder")}
    </Button>
  );
}
