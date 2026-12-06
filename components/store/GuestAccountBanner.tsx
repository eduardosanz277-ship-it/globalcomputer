"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { gcSetAuthNext } from "@/lib/store-cart";
import { cn } from "@/utils/cn";
import { ArrowRight, UserRoundPlus } from "lucide-react";
import Link from "next/link";

/**
 * Cartel para invitados en el carrito: invita a crear la cuenta sin
 * bloquear la compra como invitado. Solo se renderiza sin sesión.
 */
export function GuestAccountBanner({
  onNavigate,
  compact = false,
}: {
  /** Al navegar al registro/login (p. ej. cerrar el cajón del carrito). */
  onNavigate?: () => void;
  /** Medidas reducidas (pie fijo del cajón); los textos no cambian. */
  compact?: boolean;
}) {
  const { t } = useI18n();

  // Al volver de crear la cuenta o iniciar sesión, el cliente aterriza en
  // su carrito, que conserva los productos que ya llevaba.
  function handleAuthNavigate() {
    gcSetAuthNext("/cart");
    onNavigate?.();
  }

  return (
    <div
      role="note"
      className={cn(
        "rounded-xl border border-primary/25 border-l-[3px] border-l-primary bg-[color-mix(in_srgb,#357fd2_9%,white)] shadow-sm",
        compact ? "px-3 py-2.5" : "px-3.5 py-3",
      )}
    >
      <div className={cn("flex items-start", compact ? "gap-2" : "gap-2.5")}>
        <span
          className={cn(
            "flex shrink-0 items-center justify-center rounded-lg bg-[#357fd2]/10 text-[#357fd2]",
            compact ? "h-8 w-8" : "h-9 w-9",
          )}
        >
          <UserRoundPlus className="h-5 w-5" strokeWidth={1.8} aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-semibold leading-snug text-primary">
            {t("storefront.cart.guestBannerTitle")}
          </p>
          <p className="text-xs leading-relaxed text-primary/85">
            {t("storefront.cart.guestBannerDescription")}
          </p>
        </div>
      </div>
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-2",
          compact ? "mt-2" : "mt-3",
        )}
      >
        <Link
          href="/register"
          onClick={handleAuthNavigate}
          className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-primary/30 bg-white/85 px-4 text-[13px] font-medium text-primary shadow-sm transition hover:border-primary/55 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("storefront.cart.guestBannerCta")}
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        </Link>
        <span className="text-xs text-muted-foreground">
          {t("storefront.cart.guestBannerHaveAccount")}{" "}
          <Link
            href="/login"
            onClick={handleAuthNavigate}
            className="font-medium text-primary underline underline-offset-4 hover:text-primary/90"
          >
            {t("storefront.cart.guestBannerSignIn")}
          </Link>
        </span>
      </div>
    </div>
  );
}
