"use client";

import { inter } from "@/lib/fonts/inter";
import { useI18n } from "@/components/i18n/I18nProvider";
import { cn } from "@/utils/cn";
import { Home } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export type MarketingBreadcrumbItem = {
  label: ReactNode;
  /** Obligatorio salvo en el último tramo (página actual). */
  href?: string;
};

type Props = {
  items: MarketingBreadcrumbItem[];
  className?: string;
};

function BreadcrumbHomeIcon({ className }: { className?: string }) {
  return (
    <Home
      className={cn("h-5 w-5 shrink-0 text-current", className)}
      aria-hidden
      strokeWidth={2}
      color="currentColor"
    />
  );
}

const breadcrumbButtonClassName =
  "inline-flex h-10 min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-border/80 bg-card text-sm font-semibold leading-none text-foreground shadow-sm transition hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:ring-offset-2";

/**
 * Migas del storefront: Home y Catálogo se presentan como botones sutiles
 * (superficie de tarjeta, borde suave y texto normal, como el botón Filtro).
 * Los demás enlaces conservan el tratamiento muted + hover y el último tramo
 * no navegable va en negrita.
 */
export function MarketingBreadcrumb({ items, className }: Props) {
  const { t } = useI18n();
  if (items.length === 0) return null;

  return (
    <nav
      aria-label={t("common.breadcrumb")}
      className={cn(
        inter.className,
        "text-sm font-normal text-[#55575b] sm:text-[15px]",
        "max-md:overflow-x-auto max-md:py-1 max-md:scrollbar-none",
        className,
      )}
    >
      <div className="flex flex-nowrap items-center max-md:w-max max-md:gap-0.5 md:flex md:flex-wrap md:items-center">
        {items.map((item, i) => {
          const isLast = i === items.length - 1;
          const isHome = item.href === "/";
          const isCatalog = item.href === "/products";
          const isNavigationButton = isHome || isCatalog;
          const content = isHome ? <BreadcrumbHomeIcon /> : item.label;

          return (
            <span
              key={i}
              className="inline-flex shrink-0 items-center leading-none"
            >
              {i > 0 ? (
                <span className="mx-2 leading-none sm:mx-2.5" aria-hidden>
                  /
                </span>
              ) : null}
              {item.href && (!isLast || isNavigationButton) ? (
                <Link
                  href={item.href}
                  className={
                    isNavigationButton
                      ? cn(
                          breadcrumbButtonClassName,
                          isHome ? "w-10 px-0" : "px-3.5",
                        )
                      : "inline-flex items-center leading-none text-inherit transition-colors hover:text-foreground"
                  }
                  aria-label={isHome ? t("common.home") : undefined}
                  aria-current={
                    isNavigationButton && isLast ? "page" : undefined
                  }
                >
                  {content}
                </Link>
              ) : (
                <span className="inline-flex items-center font-bold leading-none text-inherit">
                  {content}
                </span>
              )}
            </span>
          );
        })}
      </div>
    </nav>
  );
}
