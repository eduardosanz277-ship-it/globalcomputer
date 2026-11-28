"use client";

import Link from "next/link";
import { useI18n } from "@/components/i18n/I18nProvider";
import { cn } from "@/utils/cn";
import type { ProductColorVariantInfo } from "@/lib/product-color-variants";

const SWATCH_HEX: Record<string, string> = {
  black: "#171717",
  negro: "#171717",
  white: "#ffffff",
  blanco: "#ffffff",
  green: "#2f7d32",
  verde: "#2f7d32",
};

function swatchHex(colorEn: string, colorEs: string): string {
  return (
    SWATCH_HEX[colorEn.trim().toLowerCase()] ??
    SWATCH_HEX[colorEs.trim().toLowerCase()] ??
    "#9ca3af"
  );
}

function SwatchDot({ hex }: { hex: string }) {
  return (
    <span
      aria-hidden
      className="h-3.5 w-3.5 shrink-0 rounded-full border border-border shadow-inner"
      style={{ backgroundColor: hex }}
    />
  );
}

/**
 * Selector de color estilo Amazon: el mismo modelo existe como productos
 * separados por color; aquí se navega entre ellos desde la ficha.
 */
export function StorefrontColorSelector({
  info,
}: {
  info: ProductColorVariantInfo;
}) {
  const { t, locale } = useI18n();
  if (!info.siblings.length) return null;

  const ownLabel = locale === "en" ? info.ownColorEn : info.ownColorEs;

  return (
    <div className="mt-5">
      <p className="text-sm text-foreground">
        <span className="font-semibold">
          {t("storefront.productDetail.colorLabel")}:
        </span>{" "}
        {ownLabel}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <span
          aria-current="true"
          className="inline-flex items-center gap-2 rounded-full border-2 border-primary bg-primary/5 px-3 py-1.5 text-sm font-medium text-foreground"
        >
          <SwatchDot hex={swatchHex(info.ownColorEn, info.ownColorEs)} />
          {ownLabel}
        </span>
        {info.siblings.map((sibling) => {
          const label = locale === "en" ? sibling.colorEn : sibling.colorEs;
          return (
            <Link
              key={sibling.slug}
              href={`/products/${sibling.slug}`}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm text-foreground",
                "transition-colors hover:border-primary/60 hover:bg-muted/50",
              )}
            >
              <SwatchDot hex={swatchHex(sibling.colorEn, sibling.colorEs)} />
              {label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
