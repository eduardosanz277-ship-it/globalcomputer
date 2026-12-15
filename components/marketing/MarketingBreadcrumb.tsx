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
      className={cn("h-[18px] w-[18px] shrink-0 text-current", className)}
      aria-hidden
      strokeWidth={2}
      color="currentColor"
    />
  );
}

const breadcrumbLinkClassName =
  "inline-flex items-center leading-none text-inherit underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:underline focus-visible:outline-none";

/**
 * Migas del storefront (UI-10, 2026-12-15): TODOS los tramos en texto plano
 * estándar — enlaces de texto simple con separador «/», sin fondos, sin
 * píldoras, sin bordes ni sombras; nada parece botón. El último tramo
 * (página actual) va en texto en negrita, sin enlace. Antes Home y Catálogo
 * se renderizaban como botones con superficie de tarjeta y el resto como
 * texto, y esa mezcla era el defecto corregido.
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
          const isNavigationLink = isHome || isCatalog;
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
              {item.href && (!isLast || isNavigationLink) ? (
                <Link
                  href={item.href}
                  className={breadcrumbLinkClassName}
                  aria-label={isHome ? t("common.home") : undefined}
                  aria-current={
                    isNavigationLink && isLast ? "page" : undefined
                  }
                >
                  {content}
                </Link>
              ) : (
                <span
                  className="inline-flex items-center font-bold leading-none text-inherit"
                  aria-current={isLast ? "page" : undefined}
                >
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
