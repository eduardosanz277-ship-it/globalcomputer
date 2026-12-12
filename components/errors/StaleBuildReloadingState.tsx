"use client";

import { Loader2 } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";

/**
 * Estado neutro mientras el boundary rescata una sesión de build viejo con
 * la recarga automática: la tarjeta de error ni se pinta, el cliente solo
 * ve un instante de «actualizando» y sigue donde estaba.
 */
export function StaleBuildReloadingState() {
  const { t } = useI18n();

  return (
    <div
      className="flex w-full items-center justify-center gap-3 px-4 py-16 text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden />
      <p className="text-sm font-medium">{t("common.staleBuildReloading")}</p>
    </div>
  );
}
