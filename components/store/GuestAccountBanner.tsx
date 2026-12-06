"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/utils/cn";
import { UserRoundPlus } from "lucide-react";
import Link from "next/link";

/**
 * Cartel para invitados en el carrito: invita a crear la cuenta sin
 * bloquear la compra como invitado. Solo se renderiza sin sesión.
 */
export function GuestAccountBanner({
  onNavigate,
}: {
  /** Al navegar al registro/login (p. ej. cerrar el cajón del carrito). */
  onNavigate?: () => void;
}) {
  const { t } = useI18n();

  return (
    <div
      role="note"
      className="rounded-xl border border-primary/25 border-l-[3px] border-l-primary bg-[color-mix(in_srgb,#357fd2_9%,white)] px-3.5 py-3 shadow-sm"
    >
      <div className="flex items-start gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#357fd2]/10 text-[#357fd2]">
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
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Link
          href="/register"
          onClick={onNavigate}
          className={cn(
            buttonVariants({ variant: "default", size: "sm" }),
            "h-8 rounded-lg px-3.5 text-[13px]",
          )}
        >
          {t("storefront.cart.guestBannerCta")}
        </Link>
        <span className="text-xs text-muted-foreground">
          {t("storefront.cart.guestBannerHaveAccount")}{" "}
          <Link
            href="/login"
            onClick={onNavigate}
            className="font-medium text-primary underline underline-offset-4 hover:text-primary/90"
          >
            {t("storefront.cart.guestBannerSignIn")}
          </Link>
        </span>
      </div>
    </div>
  );
}
