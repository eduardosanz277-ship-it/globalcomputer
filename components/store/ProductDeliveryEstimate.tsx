"use client";

import { Truck } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { cn } from "@/utils/cn";

/**
 * Entrega estimada junto al precio y el botón de compra, con la redacción
 * fijada por Jose (2026-12-06): «Entrega estimada: de 3 a 10 días hábiles
 * una vez procesada la orden».
 */
export function ProductDeliveryEstimate({
  className,
}: {
  className?: string;
}) {
  const { t } = useI18n();

  return (
    <p
      role="note"
      className={cn(
        "flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground",
        className,
      )}
    >
      <Truck
        className="mt-0.5 h-4 w-4 shrink-0 text-primary"
        strokeWidth={2}
        aria-hidden
      />
      <span>{t("storefront.productDetail.deliveryEstimate")}</span>
    </p>
  );
}
