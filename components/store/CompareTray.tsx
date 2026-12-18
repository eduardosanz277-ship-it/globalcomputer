"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import {
  clearCompareSelection,
  useCompareSelection,
} from "@/lib/store-compare";
import { cn } from "@/utils/cn";
import { Scale, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Bandeja del comparador (mejora 2026-12-12): aparece centrada abajo
 * cuando hay al menos un producto marcado, con el conteo y el acceso a
 * la vista `/compare`. En la propia vista de comparación, en el
 * checkout y en el panel de administración no se muestra. Cuando la
 * barra fija de compra de la ficha está visible, la regla
 * `body.gc-buybar-visible .gc-compare-tray` de globals.css la sube para
 * que no se encimen.
 */
export function CompareTray() {
  const { t } = useI18n();
  const pathname = usePathname();
  const selection = useCompareSelection();

  if (selection.length === 0) return null;
  if (
    pathname === "/compare" ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/checkout")
  ) {
    return null;
  }

  return (
    <div className="gc-compare-tray fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex justify-center px-4">
      <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border bg-card/95 p-1.5 shadow-lg backdrop-blur">
        {selection.length < 2 ? (
          // Con un solo producto el botón queda deshabilitado pero
          // parecía clicable y nada explicaba por qué (ronda UX 30,
          // 2026-12-17): la bandeja dice qué falta.
          <span className="max-w-[180px] pl-2 text-xs leading-tight text-muted-foreground sm:max-w-none">
            {t("storefront.compare.trayNeedMore")}
          </span>
        ) : null}
        <Link
          href="/compare"
          className={cn(
            "inline-flex h-9 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90",
            selection.length < 2 && "pointer-events-none opacity-50",
          )}
          aria-disabled={selection.length < 2}
        >
          <Scale className="h-4 w-4 shrink-0" aria-hidden />
          {t("storefront.compare.trayAction").replace(
            "{count}",
            String(selection.length),
          )}
        </Link>
        <button
          type="button"
          onClick={() => clearCompareSelection()}
          aria-label={t("storefront.compare.trayClear")}
          title={t("storefront.compare.trayClear")}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
