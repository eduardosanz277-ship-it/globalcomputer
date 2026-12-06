"use client";

import { CartProductsLoadError } from "@/components/store/CartProductsLoadError";
import { cartLineUnitPrice } from "@/components/store/cart-line-price";
import { formatUsd } from "@/components/store/store-cart-format";
import { StoreQuantityStepper } from "@/components/store/StoreQuantityStepper";
import { Button } from "@/components/ui/button";
import {
  gcCartLineKey,
  gcCartRemoveProduct,
  gcCartSetQty,
  type GcCartItem,
} from "@/lib/store-cart";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import type { StorefrontProduct } from "@/modules/catalog/storefront-product.shared";
import {
  storefrontLocalizedText,
  storefrontPrimaryImageUrl,
  storefrontProductDisplayName,
  storefrontVariantOptionDisplayValue,
  storefrontVariantOptionKeysInOrder,
  storefrontVariantOptionLabelKey,
} from "@/modules/catalog/storefront-product.shared";
import { useI18n } from "@/components/i18n/I18nProvider";
import { formatClientError } from "@/lib/errors/format-client-error";
import { cn } from "@/utils/cn";
import { ImageOff, Trash2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "react-toastify";

function toastCartError(error: unknown, t: (key: string) => string) {
  toast.error(
    formatClientError(error, t, {
      errorMessage: t("storefront.cart.toastUpdateError"),
    }),
  );
}

function CartLineSkeleton({ dense }: { dense?: boolean }) {
  return (
    <div
      className={cn(
        "flex gap-3 rounded-2xl border border-border/50 bg-card/80 p-3",
        dense && "p-2.5",
      )}
    >
      <div className="h-20 w-20 shrink-0 animate-pulse rounded-xl bg-zinc-300/90 dark:bg-zinc-600/80 md:h-24 md:w-24" />
      <div className="min-w-0 flex-1 space-y-2 py-0.5">
        <div className="h-4 w-56 max-w-[85%] animate-pulse rounded bg-zinc-300/90 dark:bg-zinc-600/80" />
        <div className="h-3 w-24 animate-pulse rounded bg-zinc-300/90 dark:bg-zinc-600/80" />
        <div className="h-8 w-28 animate-pulse rounded-lg bg-zinc-300/90 dark:bg-zinc-600/80" />
      </div>
    </div>
  );
}

function CartLineRow({
  item,
  product,
  tier,
  dense,
  onProductNavigate,
  runCartMutation,
}: {
  item: GcCartItem;
  product: StorefrontProduct | undefined;
  tier: StorefrontPriceTier;
  dense?: boolean;
  onProductNavigate?: () => void;
  runCartMutation: (fn: () => Promise<void>) => Promise<void>;
}) {
  const { locale, t } = useI18n();

  const handleRemove = async (id: string, variantSku?: string) => {
    try {
      await runCartMutation(() => gcCartRemoveProduct(id, variantSku));
    } catch (error) {
      toastCartError(error, t);
    }
  };

  const handleQtyChange = async (
    id: string,
    nextQty: number,
    maxQty?: number,
    variantSku?: string,
  ) => {
    try {
      await runCartMutation(() => gcCartSetQty(id, nextQty, maxQty, variantSku));
    } catch (error) {
      toastCartError(error, t);
    }
  };

  if (!product) {
    return (
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border/70 bg-muted/30 px-4 py-3 text-sm",
          dense && "py-2.5",
        )}
      >
        <p className="text-muted-foreground">
          {t("storefront.cart.productUnavailable")}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => void handleRemove(item.productId, item.variantSku)}
        >
          {t("storefront.cart.remove")}
        </Button>
      </div>
    );
  }

  const displayName = storefrontProductDisplayName(product, locale);
  const displayBrand = storefrontLocalizedText(
    locale,
    product.brand_name,
    product.brand_name_en,
  );
  const img = storefrontPrimaryImageUrl(product);
  const unit = cartLineUnitPrice(product, tier, item.variantSku);
  const lineTotal = unit * item.qty;
  const maxQty = Math.max(0, product.stock);
  const displaySku = item.variantSku ?? product.sku;
  const variantConfig = item.variantOptions
    ? storefrontVariantOptionKeysInOrder(item.variantOptions)
        .map((key) => {
          const labelKey = storefrontVariantOptionLabelKey(key);
          const label = labelKey ? t(labelKey) : key;
          const value = storefrontVariantOptionDisplayValue(
            key,
            item.variantOptions?.[key] ?? "",
            t("storefront.productDetail.variantNoHardDrive"),
          );
          return `${label}: ${value}`;
        })
        .join(" · ")
    : null;
  return (
    <div
      className={cn(
        "flex gap-3 rounded-2xl border border-border/50 bg-card p-3 shadow-soft transition hover:border-border",
        dense && "p-2.5",
      )}
    >
      <Link
        href={`/products/${product.slug}`}
        onClick={onProductNavigate}
        className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-muted/50 ring-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:h-24 md:w-24"
      >
        {img ? (
          <Image src={img} alt="" fill className="object-cover" sizes="96px" />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center text-muted-foreground"
            role="img"
            aria-label={t("storefront.card.imageMissingAria")}
          >
            <ImageOff
              className="h-7 w-7 shrink-0 opacity-50"
              strokeWidth={1.25}
              aria-hidden
            />
          </div>
        )}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            {displayBrand ? (
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {displayBrand}
              </p>
            ) : null}
            <Link
              href={`/products/${product.slug}`}
              onClick={onProductNavigate}
              className="line-clamp-2 text-sm font-semibold leading-snug text-foreground hover:text-primary"
            >
              {displayName}
            </Link>
            {displaySku.trim() ? (
              <p className="mt-1 text-left text-[11px] leading-tight">
                <span className="text-muted-foreground/80">
                  {t("storefront.productDetail.skuLabel")}{" "}
                </span>
                <span className="text-muted-foreground">{displaySku.trim()}</span>
              </p>
            ) : null}
            {variantConfig ? (
              <p className="mt-1 text-left text-[11px] font-medium leading-tight text-foreground/80">
                {variantConfig}
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
            aria-label={t("storefront.cart.removeFromCartAria")}
            onClick={() => void handleRemove(product.id, item.variantSku)}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <StoreQuantityStepper
            value={item.qty}
            max={maxQty}
            className="h-10 rounded-lg border-border/80 bg-white shadow-none dark:bg-white [&>button]:w-8 [&>button_svg]:h-4 [&>button_svg]:w-4 [&>input]:min-w-[2rem] [&>input]:w-[2.5rem] [&>input]:px-1 [&>input]:text-sm"
            allowDecrementAtMin
            onDecrementAtMin={() => void handleRemove(product.id, item.variantSku)}
            onChange={(nextQty) =>
              void handleQtyChange(product.id, nextQty, product.stock, item.variantSku)
            }
          />
          <div className="flex flex-col items-end gap-0.5">
            <span className="text-xs text-muted-foreground">
              {formatUsd(unit)} {t("storefront.cart.each")}
            </span>
            <span className="text-sm font-bold tabular-nums text-foreground">
              {formatUsd(lineTotal)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function StoreCartLineItems({
  items,
  productsById,
  loading,
  loadError = null,
  onRetryLoad,
  mutationPending,
  summaryPending,
  runCartMutation,
  tier,
  dense,
  onProductNavigate,
}: {
  items: GcCartItem[];
  productsById: Record<string, StorefrontProduct>;
  loading: boolean;
  /** Fallo al cargar productos del carrito (red / API); no es “producto dado de baja”. */
  loadError?: unknown | null;
  onRetryLoad?: () => void;
  mutationPending: boolean;
  /** Pending de importes/envío: listado y precios se revelan a la vez. */
  summaryPending?: boolean;
  runCartMutation: (fn: () => Promise<void>) => Promise<void>;
  tier: StorefrontPriceTier;
  dense?: boolean;
  onProductNavigate?: () => void;
}) {
  const { t } = useI18n();

  if (items.length === 0) {
    return null;
  }

  const showSkeleton =
    !loadError && (loading || mutationPending || Boolean(summaryPending));

  if (showSkeleton) {
    return (
      <>
        {items.map((item) => (
          <CartLineSkeleton key={gcCartLineKey(item)} dense={dense} />
        ))}
      </>
    );
  }

  if (loadError) {
    return (
      <CartProductsLoadError error={loadError} onRetry={onRetryLoad} />
    );
  }

  const linesNewestFirst = [...items].reverse();

  return (
    <>
      {linesNewestFirst.map((line) => (
        <CartLineRow
          key={gcCartLineKey(line)}
          item={line}
          product={productsById[line.productId]}
          tier={tier}
          dense={dense}
          onProductNavigate={onProductNavigate}
          runCartMutation={runCartMutation}
        />
      ))}
    </>
  );
}
