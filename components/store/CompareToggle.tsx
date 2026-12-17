"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import {
  GC_COMPARE_MAX,
  toggleCompareProduct,
  useCompareSelection,
} from "@/lib/store-compare";
import { cn } from "@/utils/cn";

/**
 * Casilla «Comparar» del comparador (mejora 2026-12-12): es un control
 * de selección, no un botón de acción, y se presenta como lo que es.
 * La selección vive en localStorage (lib/store-compare) y la bandeja
 * flotante lleva a la vista de comparación. La usan las tarjetas de los
 * listados y la ficha del producto (corrección UX 2026-12-17: la ficha
 * no ofrecía comparar el producto principal).
 */
export function CompareToggle({
  productId,
  className,
}: {
  productId: string;
  className?: string;
}) {
  const { t } = useI18n();
  const selection = useCompareSelection();
  const selected = selection.includes(productId);
  const full = !selected && selection.length >= GC_COMPARE_MAX;
  return (
    <label
      className={cn(
        "mt-2 inline-flex w-fit cursor-pointer items-center gap-1.5 text-[12px] font-medium text-muted-foreground transition hover:text-foreground",
        full && "cursor-not-allowed opacity-50",
        className,
      )}
      title={full ? t("storefront.compare.toggleFullTitle") : undefined}
    >
      <input
        type="checkbox"
        className="h-4 w-4 shrink-0 cursor-pointer accent-[#357fd2] disabled:cursor-not-allowed"
        checked={selected}
        disabled={full}
        onChange={() => toggleCompareProduct(productId)}
      />
      {t("storefront.compare.toggle")}
    </label>
  );
}
