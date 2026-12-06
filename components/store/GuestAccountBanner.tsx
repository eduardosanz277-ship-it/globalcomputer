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
  /** Tira fina de una fila con textos cortos propios (pie fijo del cajón). */
  compact?: boolean;
}) {
  const { t } = useI18n();

  // Al volver de crear la cuenta o iniciar sesión, el cliente aterriza en
  // su carrito, que conserva los productos que ya llevaba.
  function handleAuthNavigate() {
    gcSetAuthNext("/cart");
    onNavigate?.();
  }

  // Cajón: tira fina de una fila (diseño aprobado por Jose el 2026-12-05).
  if (compact) {
    return (
      <div
        role="note"
        className="flex items-center gap-2 rounded-xl bg-[color-mix(in_srgb,#357fd2_9%,white)] px-3 py-2"
      >
        <UserRoundPlus
          className="h-[18px] w-[18px] shrink-0 text-[#357fd2]"
          strokeWidth={1.8}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs leading-tight font-semibold text-primary">
            {t("storefront.cart.guestBannerCompactTitle")}
          </p>
          <p className="text-[11px] leading-tight text-primary/85">
            {t("storefront.cart.guestBannerCompactDescription")}
          </p>
        </div>
        <Link
          href="/register"
          onClick={handleAuthNavigate}
          className="inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1.5 rounded-full border border-primary/25 bg-white/60 px-2.5 text-[11px] font-medium whitespace-nowrap text-primary transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:border-primary/40 hover:bg-white/80"
        >
          {t("storefront.cart.guestBannerCta")}
          <ArrowRight className="h-3 w-3" strokeWidth={2} aria-hidden />
        </Link>
      </div>
    );
  }

  return (
    <div
      role="note"
      className={cn(
        "rounded-xl border border-primary/25 border-l-[3px] border-l-primary bg-[color-mix(in_srgb,#357fd2_9%,white)] shadow-sm",
        compact ? "px-3 py-2" : "px-3.5 py-3",
      )}
    >
      <div className={cn("flex items-start", compact ? "gap-2" : "gap-2.5")}>
        <span
          className={cn(
            "flex shrink-0 items-center justify-center rounded-lg bg-[#357fd2]/10 text-[#357fd2]",
            compact ? "h-7 w-7" : "h-9 w-9",
          )}
        >
          <UserRoundPlus
            className={compact ? "h-4 w-4" : "h-5 w-5"}
            strokeWidth={1.8}
            aria-hidden
          />
        </span>
        <div
          className={cn(
            "min-w-0 flex-1",
            compact ? "space-y-0" : "space-y-1",
          )}
        >
          <p
            className={cn(
              "font-semibold text-primary",
              compact ? "text-[13px] leading-tight" : "text-sm leading-snug",
            )}
          >
            {t("storefront.cart.guestBannerTitle")}
          </p>
          <p
            className={cn(
              "text-primary/85",
              compact ? "text-[11px] leading-tight" : "text-xs leading-relaxed",
            )}
          >
            {t("storefront.cart.guestBannerDescription")}
          </p>
        </div>
      </div>
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-2",
          compact ? "mt-1.5" : "mt-3",
        )}
      >
        <Link
          href="/register"
          onClick={handleAuthNavigate}
          className={cn(
            "inline-flex w-fit items-center justify-center gap-1.5 whitespace-nowrap rounded-full border font-medium text-primary transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            compact
              ? "h-6 border-primary/25 bg-white/60 px-2.5 text-[11px] hover:border-primary/40 hover:bg-white/80"
              : "h-7 border-primary/30 bg-white/85 px-3 text-xs shadow-sm hover:border-primary/55 hover:bg-white",
          )}
        >
          {t("storefront.cart.guestBannerCta")}
          <ArrowRight className="h-3 w-3" strokeWidth={2} aria-hidden />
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
