"use client";

import { useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { cn } from "@/utils/cn";

type StoreQuantityStepperProps = {
  value: number;
  min?: number;
  max: number;
  disabled?: boolean;
  className?: string;
  onChange: (next: number) => void;
  allowDecrementAtMin?: boolean;
  onDecrementAtMin?: () => void;
};

export function StoreQuantityStepper({
  value,
  min = 1,
  max,
  disabled = false,
  className,
  onChange,
  allowDecrementAtMin = false,
  onDecrementAtMin,
}: StoreQuantityStepperProps) {
  const { t } = useI18n();
  const canDec = !disabled && (value > min || allowDecrementAtMin);
  const canInc = !disabled && value < max;

  // Borrador de escritura directa: null = no se está editando (se muestra `value`).
  // La ref es la fuente de verdad al confirmar, para que Enter, Escape y blur no apliquen dos veces.
  const draftRef = useRef<string | null>(null);
  const [draft, setDraftState] = useState<string | null>(null);
  const setDraft = (next: string | null) => {
    draftRef.current = next;
    setDraftState(next);
  };

  const commitDraft = () => {
    const raw = draftRef.current;
    if (raw === null) return;
    draftRef.current = null;
    setDraftState(null);
    const parsed = Number.parseInt(raw, 10);
    if (raw.trim() === "" || Number.isNaN(parsed)) return; // vacío o inválido: restaura el valor anterior
    const clamped = Math.min(max, Math.max(min, parsed));
    if (clamped !== value) onChange(clamped);
  };

  return (
    <div
      className={cn(
        "flex h-12 w-fit shrink-0 self-start items-stretch overflow-hidden rounded-xl border border-border/35 bg-white shadow-sm dark:border-border/50 dark:bg-card",
        disabled && "pointer-events-none opacity-40",
        className,
      )}
      role="group"
      aria-label={t("storefront.productDetail.quantityAria")}
    >
      <button
        type="button"
        className="flex w-11 items-center justify-center text-muted-foreground transition hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset disabled:opacity-30"
        aria-label={
          value <= min && allowDecrementAtMin
            ? t("storefront.cart.removeFromCartAria")
            : t("storefront.productDetail.quantityDecreaseAria")
        }
        disabled={!canDec}
        onClick={() => {
          if (value <= min) {
            if (allowDecrementAtMin) onDecrementAtMin?.();
            return;
          }
          onChange(Math.max(min, value - 1));
        }}
      >
        <Minus className="h-4 w-4" strokeWidth={2.75} />
      </button>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        enterKeyHint="done"
        disabled={disabled}
        aria-label={t("storefront.productDetail.quantityAria")}
        className="w-[3.25rem] min-w-[2.75rem] border-x border-border/50 bg-transparent px-2 text-center text-sm font-semibold tabular-nums text-foreground outline-none"
        value={draft ?? String(value)}
        onFocus={(event) => {
          setDraft(String(value));
          event.target.select();
        }}
        onChange={(event) => {
          setDraft(event.target.value.replace(/[^0-9]/g, "").slice(0, 6));
        }}
        onBlur={commitDraft}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commitDraft();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            setDraft(null);
            event.currentTarget.blur();
          }
        }}
      />
      <button
        type="button"
        className="flex w-11 items-center justify-center text-muted-foreground transition hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset disabled:opacity-30"
        aria-label={t("storefront.productDetail.quantityIncreaseAria")}
        disabled={!canInc}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus className="h-4 w-4" strokeWidth={2.75} />
      </button>
    </div>
  );
}
