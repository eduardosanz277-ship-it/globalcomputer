"use client";

import { Truck } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { resolveCameShippingGroup } from "@/modules/shipping/came-shipping-groups";
import type { CameShippingGroup } from "@/modules/shipping/came-shipping-groups";
import { cn } from "@/utils/cn";

const GROUP_MESSAGE_KEY: Record<CameShippingGroup, string> = {
  paqueteria: "storefront.productDetail.cameShippingParcel",
  motores: "storefront.productDetail.cameShippingMotors",
  barreras: "storefront.productDetail.cameShippingBarriers",
  torniquete_sencillo:
    "storefront.productDetail.cameShippingTurnstileSingle",
  torniquete_doble: "storefront.productDetail.cameShippingTurnstileDouble",
  torniquete_cintura: "storefront.productDetail.cameShippingTurnstileWaist",
  bolardos: "storefront.productDetail.cameShippingBollards",
};

/**
 * Frase de envío visible en la ficha SOLO para productos CAME (tabla
 * aprobada por Jose el 2026-12-19): cada grupo muestra su tarifa antes de
 * pagar y deja claro que no hay envío gratis. Las demás marcas no
 * muestran esta nota.
 */
export function ProductCameShippingNote({
  brandSlug,
  sku,
  className,
}: {
  brandSlug: string | null | undefined;
  sku: string | null | undefined;
  className?: string;
}) {
  const { t } = useI18n();
  const group = resolveCameShippingGroup(brandSlug, sku);
  if (!group) return null;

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
      <span>{t(GROUP_MESSAGE_KEY[group])}</span>
    </p>
  );
}
