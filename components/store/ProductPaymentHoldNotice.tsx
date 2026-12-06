"use client";

import { CreditCard } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { cn } from "@/utils/cn";

/**
 * Aviso junto a la acción de compra: al pagar solo se hace una retención
 * temporal de fondos en la tarjeta, sin cobro; la tienda captura el cobro
 * manualmente cuando confirma la disponibilidad y despacha el pedido.
 */
export function ProductPaymentHoldNotice({
  className,
  compact = false,
}: {
  className?: string;
  /** Letra un punto menor y renglones más juntos (pie del cajón). */
  compact?: boolean;
}) {
  const { t } = useI18n();

  return (
    <p
      role="note"
      className={cn(
        "flex items-start gap-2 text-muted-foreground",
        compact ? "text-xs leading-snug" : "text-[13px] leading-relaxed",
        className,
      )}
    >
      <CreditCard
        className="mt-0.5 h-4 w-4 shrink-0 text-primary"
        strokeWidth={2}
        aria-hidden
      />
      <span>{t("storefront.productDetail.paymentHoldNotice")}</span>
    </p>
  );
}
