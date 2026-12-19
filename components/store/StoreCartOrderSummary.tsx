"use client";

import { computeCartSubtotal } from "@/components/store/cart-line-price";
import { formatUsd } from "@/components/store/store-cart-format";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { useI18n } from "@/components/i18n/I18nProvider";
import { resolveClientLocale } from "@/lib/i18n/client-locale";
import { savePendingCheckout } from "@/lib/pending-checkout";
import { computeSiteOfferOnSubtotal } from "@/lib/site-offer-discount";
import type { PublicSiteOffer } from "@/lib/site-offer.types";
import {
  gcCartTotalUnits,
  type GcCartItem,
} from "@/lib/store-cart";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import type { StorefrontProduct } from "@/modules/catalog/storefront-product.shared";
import {
  BUSINESS_FREE_SHIPPING_MIN_SUBTOTAL,
  RETAIL_FREE_SHIPPING_MIN_SUBTOTAL,
} from "@/modules/shipping/shipping.calculator";
import type { ShippingQuote } from "@/modules/shipping/shipping.types";
import { cn } from "@/utils/cn";
import { FileDown, Gift, Info, Loader2, MessageCircle, Store, Truck } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { formatClientError } from "@/lib/errors/format-client-error";
import { toast } from "react-toastify";
import { GuestAccountBanner } from "@/components/store/GuestAccountBanner";
import { ProductPaymentHoldNotice } from "@/components/store/ProductPaymentHoldNotice";
import { useCartQuoteDownload } from "@/components/store/useCartQuoteDownload";
import { usePickupOrderSubmit } from "@/components/store/usePickupOrderSubmit";

/** Skeleton de importe: misma caja que el número para no cambiar la altura de la fila. */
function CartAmountValue({
  pending,
  updatingLabel,
  children,
  className,
}: {
  pending: boolean;
  updatingLabel: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative inline-flex items-center justify-end leading-none",
        className,
      )}
      aria-busy={pending || undefined}
      aria-live="polite"
    >
      <span className={cn(pending && "invisible")}>{children}</span>
      {pending ? (
        <>
          <span
            className="absolute inset-x-0 inset-y-[0.12em] animate-pulse rounded-sm bg-zinc-300/90 dark:bg-zinc-600/80"
            aria-hidden
          />
          <span className="sr-only">{updatingLabel}</span>
        </>
      ) : null}
    </span>
  );
}

export function StoreCartOrderSummary({
  items,
  productsById,
  loading,
  productsLoadFailed = false,
  tier,
  variant,
  panelOpen,
  isGuest = false,
  showGuestBanner = true,
  onGuestBannerNavigate,
  onContinueShopping,
  onUiPendingChange,
  onQuoteAddressRequest,
}: {
  items: GcCartItem[];
  productsById: Record<string, StorefrontProduct>;
  loading: boolean;
  /** Fallo al hidratar productos: no tratar como “producto no disponible” ni pending infinito. */
  productsLoadFailed?: boolean;
  tier: StorefrontPriceTier;
  variant: "drawer" | "page";
  panelOpen?: boolean;
  /** Sin sesión iniciada: muestra el cartel que invita a crear la cuenta. */
  isGuest?: boolean;
  /**
   * En el cajón el resumen vive en el pie fijo, así que el cartel queda
   * fijo encima de los totales (Opción A aprobada por Jose, 2026-12-05).
   */
  showGuestBanner?: boolean;
  /** Al pulsar un enlace del cartel de invitado (p. ej. cerrar el cajón). */
  onGuestBannerNavigate?: () => void;
  onContinueShopping?: () => void;
  /** Notifica al padre para sincronizar skeleton del listado con los importes. */
  onUiPendingChange?: (pending: boolean) => void;
  /** Abre el panel de dirección de envío (página /cart o paso del drawer). */
  onQuoteAddressRequest: () => void;
}) {
  const { t, locale } = useI18n();
  const subtotal = computeCartSubtotal(items, productsById, tier);
  const totalUnits = gcCartTotalUnits(items);
  const hasUnresolvedProducts =
    !productsLoadFailed &&
    items.some((line) => !productsById[line.productId]);
  const hasSurchargeProducts = items.some((line) => {
    const product = productsById[line.productId];
    if (!product) return false;
    return (
      product.shipping_type === "non_standard" &&
      Number(product.shipping_surcharge_per_unit) > 0
    );
  });

  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const checkoutLockRef = useRef(false);
  const { pickupLoading, submitPickupOrder } = usePickupOrderSubmit(items);
  /**
   * Revisión previa de la recogida (revisión UX 2026-12-15, hallazgo
   * crítico de la prueba como compañía): el botón «Recoger en tienda»
   * enviaba la orden con un solo clic, sin revisión. Ahora el primer
   * clic abre un panel de confirmación con unidades y total, y solo el
   * segundo («Sí, enviar la orden») crea la orden.
   */
  const [pickupConfirmOpen, setPickupConfirmOpen] = useState(false);
  useEffect(() => {
    if (items.length === 0) setPickupConfirmOpen(false);
  }, [items.length]);
  const { quotePdfLoading, downloadQuote } = useCartQuoteDownload(items);
  const [liveOffer, setLiveOffer] = useState<PublicSiteOffer | null>(null);
  const [shippingQuote, setShippingQuote] = useState<ShippingQuote | null>(
    null,
  );
  const [shippingLoading, setShippingLoading] = useState(
    () => items.length > 0,
  );

  useEffect(() => {
    if (variant === "drawer" && !panelOpen) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/shop/offer", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as PublicSiteOffer;
        if (!cancelled) setLiveOffer(data);
      } catch {
        if (!cancelled) {
          setLiveOffer({ offerAmount: 0, offerPercentage: 0 });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [variant, panelOpen]);

  useLayoutEffect(() => {
    if (variant === "drawer" && !panelOpen) return;
    if (items.length === 0 || productsLoadFailed) {
      setShippingLoading(false);
      return;
    }
    setShippingLoading(true);
  }, [items, hasUnresolvedProducts, productsLoadFailed, variant, panelOpen, locale]);

  useEffect(() => {
    if (variant === "drawer" && !panelOpen) return;
    if (items.length === 0) {
      setShippingQuote(null);
      setShippingLoading(false);
      return;
    }
    /** Fallo de hidratación: no cotizar envío ni dejar pending infinito. */
    if (productsLoadFailed) {
      setShippingQuote(null);
      setShippingLoading(false);
      return;
    }
    /** Mantener skeleton de envío alineado mientras aún cargan los productos. */
    if (hasUnresolvedProducts) {
      setShippingQuote(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/shop/shipping/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items, locale }),
          cache: "no-store",
        });
        if (!res.ok) {
          if (!cancelled) setShippingQuote(null);
          return;
        }
        const data = (await res.json()) as ShippingQuote;
        if (!cancelled) setShippingQuote(data);
      } catch {
        if (!cancelled) setShippingQuote(null);
      } finally {
        if (!cancelled) setShippingLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [items, hasUnresolvedProducts, productsLoadFailed, variant, panelOpen, locale]);

  async function goToStripeCheckout() {
    if (checkoutLockRef.current) return;
    if (items.length === 0 || productsLoadFailed || hasUnresolvedProducts) return;
    if (shippingQuote?.requiresQuote) return;
    checkoutLockRef.current = true;
    setCheckoutLoading(true);
    const checkoutLocale = resolveClientLocale(locale);
    console.info("[checkout] locale al pagar", {
      reactLocale: locale,
      resolvedLocale: checkoutLocale,
    });
    try {
      const res = await fetch("/api/checkout/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, locale: checkoutLocale }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        cartId?: string;
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        if (res.status === 503 || data.code === "NETWORK") {
          throw new TypeError("Failed to fetch");
        }
        throw new Error(
          data.error ?? t("storefront.cart.toastCheckoutStartError"),
        );
      }
      if (data.url) {
        // Checkout alojado en Shopify: se guarda el id de su carrito para
        // reconciliar el carrito local al volver (Shopify borra ese
        // carrito solo si la compra se completa).
        if (data.cartId) {
          savePendingCheckout(data.cartId, items);
        }
        window.location.assign(data.url);
        return;
      }
      throw new Error(t("storefront.cart.toastCheckoutInvalidResponse"));
    } catch (e) {
      checkoutLockRef.current = false;
      setCheckoutLoading(false);
      toast.error(
        formatClientError(e, t, {
          errorMessage: t("storefront.cart.toastCheckoutStartError"),
        }),
      );
    }
  }

  function openManualQuoteAddress() {
    if (
      items.length === 0 ||
      productsLoadFailed ||
      hasUnresolvedProducts ||
      !shippingQuote?.requiresQuote ||
      !shippingQuote.whatsappUrl
    ) {
      return;
    }
    onQuoteAddressRequest();
  }

  /**
   * La cotización manual por superar el tope es solo de las cuentas de
   * compañía (orden de Jose, 2026-12-05): para el cliente final esa rama
   * no existe en el resumen, paga en Shopify en todos los montos.
   */
  const requiresQuote =
    tier === "business" && Boolean(shippingQuote?.requiresQuote);
  /** Cliente final con envío gratis (desde $149, como en Shopify). */
  const retailFreeShipping =
    tier === "client" && Boolean(shippingQuote?.freeShippingApplied);
  /** Compañía con envío gratis (desde $1,000, regla de Jose 2026-12-15). */
  const businessFreeShipping =
    tier === "business" && Boolean(shippingQuote?.freeShippingApplied);
  /**
   * Lo que le falta a la compañía para llegar al envío gratis: alimenta
   * la nota motivadora del resumen («Te faltan $X para el envío gratis»).
   */
  const businessFreeShippingRemaining =
    tier === "business" &&
    !requiresQuote &&
    shippingQuote?.status === "ok" &&
    !shippingQuote.freeShippingApplied
      ? Math.max(0, BUSINESS_FREE_SHIPPING_MIN_SUBTOTAL - subtotal)
      : 0;
  /**
   * Lo que le falta al CLIENTE FINAL para llegar al envío gratis (desde
   * $149): la misma nota motivadora que ya tenía la compañía. Sin ella el
   * cliente veía el cobro de envío sin saber cuánto le faltaba para no
   * pagarlo (UX ronda 21, 2026-12-17).
   */
  const retailFreeShippingRemaining =
    tier === "client" &&
    shippingQuote?.status === "ok" &&
    !shippingQuote.freeShippingApplied
      ? Math.max(0, RETAIL_FREE_SHIPPING_MIN_SUBTOTAL - subtotal)
      : 0;
  const checkoutDisabled =
    loading ||
    items.length === 0 ||
    productsLoadFailed ||
    hasUnresolvedProducts ||
    checkoutLoading ||
    shippingLoading ||
    requiresQuote ||
    shippingQuote?.status === "no_rate" ||
    shippingQuote?.status === "invalid";

  const offerResolved: PublicSiteOffer = liveOffer ?? {
    offerAmount: 0,
    offerPercentage: 0,
  };
  const offerAmount = offerResolved.offerAmount;
  const offerPercentage = offerResolved.offerPercentage;
  const hasOffer = offerPercentage > 0;
  const formatOfferPercentage = (value: number) =>
    Number.isInteger(value)
      ? value.toString()
      : value.toFixed(2).replace(/\.?0+$/, "");
  const {
    applies: offerApplies,
    discountUsd,
    totalAfterDiscountUsd,
  } = computeSiteOfferOnSubtotal(subtotal, offerResolved);

  const shippingTotal =
    shippingQuote && shippingQuote.status === "ok"
      ? shippingQuote.shippingTotal
      : 0;
  const orderTotal = requiresQuote
    ? totalAfterDiscountUsd
    : totalAfterDiscountUsd + shippingTotal;

  const offerText = t("storefront.cart.offerBanner")
    .replace("{pct}", formatOfferPercentage(offerPercentage))
    .replace("{amount}", formatUsd(offerAmount));

  /** Productos, mutación o envío: un solo pending para importes (y listado vía callback). */
  const pricesPending =
    items.length > 0 && (loading || shippingLoading || hasUnresolvedProducts);

  useLayoutEffect(() => {
    onUiPendingChange?.(pricesPending);
  }, [pricesPending, onUiPendingChange]);

  useEffect(() => {
    return () => {
      onUiPendingChange?.(false);
    };
  }, [onUiPendingChange]);

  const updatingLabel = t("storefront.cart.amountsUpdating");

  const quoteDisabled =
    loading ||
    items.length === 0 ||
    productsLoadFailed ||
    hasUnresolvedProducts ||
    pricesPending ||
    !shippingQuote?.whatsappUrl;

  const payButton = (
    <Button
      type="button"
      size={variant === "page" ? "lg" : "default"}
      className={cn(
        "w-full rounded-xl",
        variant === "drawer" && "h-8 max-sm:px-2 max-sm:text-[13px] sm:flex-1",
        variant === "page" && "md:flex-1 lg:h-10 lg:flex-none lg:w-full",
      )}
      disabled={checkoutDisabled}
      onClick={goToStripeCheckout}
    >
      {checkoutLoading ? (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
          {t("storefront.cart.openCheckout")}
        </>
      ) : (
        t("storefront.cart.payWithStripe")
      )}
    </Button>
  );

  /** Recogida en tienda: solo cuentas de compañía (tier business). */
  const pickupDisabled =
    loading ||
    items.length === 0 ||
    productsLoadFailed ||
    hasUnresolvedProducts ||
    pricesPending ||
    pickupLoading;

  const pickupButton =
    tier === "business" ? (
      <div
        className={cn(
          "w-full space-y-1.5",
          variant === "page" && "md:flex-1 lg:flex-none",
        )}
      >
        {pickupConfirmOpen ? (
          <div
            role="group"
            aria-label={t("storefront.cart.pickupConfirmTitle")}
            className="space-y-2.5 rounded-xl border border-primary/30 bg-primary/[0.05] px-3.5 py-3"
          >
            <p className="text-sm font-semibold text-foreground">
              {t("storefront.cart.pickupConfirmTitle")}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("storefront.cart.pickupConfirmDescription")
                .replace(
                  "{count}",
                  `${totalUnits} ${
                    totalUnits === 1
                      ? t("storefront.cart.itemOne")
                      : t("storefront.cart.itemMany")
                  }`,
                )
                .replace("{total}", formatUsd(totalAfterDiscountUsd))}
            </p>
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                size={variant === "page" ? "lg" : "default"}
                className="w-full gap-2 rounded-xl"
                disabled={pickupDisabled}
                onClick={() => void submitPickupOrder()}
              >
                {pickupLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    {t("storefront.cart.pickupOrderPending")}
                  </>
                ) : (
                  <>
                    <Store className="h-4 w-4" aria-hidden />
                    {t("storefront.cart.pickupConfirmSend")}
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                size={variant === "page" ? "lg" : "default"}
                className="w-full rounded-xl"
                disabled={pickupLoading}
                onClick={() => setPickupConfirmOpen(false)}
              >
                {t("storefront.cart.pickupConfirmBack")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              size={variant === "page" ? "lg" : "default"}
              className={cn(
                "w-full gap-2 rounded-xl",
                variant === "drawer" && "sm:flex-1",
                variant === "page" && "md:flex-1 lg:h-10 lg:flex-none lg:w-full",
              )}
              disabled={pickupDisabled}
              onClick={() => setPickupConfirmOpen(true)}
            >
              <Store className="h-4 w-4" aria-hidden />
              {t("storefront.cart.pickupOrder")}
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("storefront.cart.pickupOrderHint")}
            </p>
          </>
        )}
      </div>
    ) : null;

  const quoteButton = requiresQuote ? (
    shippingQuote?.whatsappUrl ? (
      <Button
        type="button"
        size={variant === "page" ? "lg" : "default"}
        className={cn(
          "w-full gap-2 rounded-xl",
          variant === "drawer" && "max-sm:px-2 max-sm:text-[13px] sm:flex-1",
          variant === "page" && "md:flex-1 lg:h-10 lg:flex-none lg:w-full",
        )}
        disabled={quoteDisabled}
        onClick={openManualQuoteAddress}
      >
        <>
          <MessageCircle className="h-4 w-4" aria-hidden />
          {t("storefront.cart.requestShippingQuote")}
        </>
      </Button>
    ) : (
      <Button type="button" className="w-full rounded-xl" disabled>
        {t("storefront.cart.requestShippingQuoteUnavailable")}
      </Button>
    )
  ) : null;

  return (
    <div
      className={cn(
        variant === "drawer" ? "space-y-2 px-0" : "space-y-4",
        variant === "page" &&
          "lg:rounded-2xl lg:border lg:border-border/60 lg:bg-card lg:p-6 lg:shadow-soft",
      )}
    >
      {isGuest && showGuestBanner ? (
        <GuestAccountBanner
          onNavigate={onGuestBannerNavigate}
          compact={variant === "drawer"}
        />
      ) : null}

      {hasOffer && !offerApplies ? (
        <div className="flex items-start gap-2 rounded-xl border border-[#357fd2]/30 bg-[#357fd2]/[0.07] px-2.5 py-2 text-sm font-medium text-[#2f6db3]">
          <Gift
            className="mt-0.5 h-5 w-5 shrink-0 text-[#357fd2]"
            aria-hidden
          />
          <span>{offerText}</span>
        </div>
      ) : null}

      {businessFreeShippingRemaining > 0 ? (
        <div className="flex items-start gap-2 rounded-xl border border-[#357fd2]/30 bg-[#357fd2]/[0.07] px-2.5 py-2 text-sm font-medium text-[#2f6db3]">
          <Truck
            className="mt-0.5 h-5 w-5 shrink-0 text-[#357fd2]"
            aria-hidden
          />
          <span>
            {t("storefront.cart.businessFreeShippingHint").replace(
              "{amount}",
              formatUsd(businessFreeShippingRemaining),
            )}
          </span>
        </div>
      ) : null}

      {retailFreeShippingRemaining > 0 ? (
        <div className="flex items-start gap-2 rounded-xl border border-[#357fd2]/30 bg-[#357fd2]/[0.07] px-2.5 py-2 text-sm font-medium text-[#2f6db3]">
          <Truck
            className="mt-0.5 h-5 w-5 shrink-0 text-[#357fd2]"
            aria-hidden
          />
          <span>
            {t("storefront.cart.retailFreeShippingHint").replace(
              "{amount}",
              formatUsd(retailFreeShippingRemaining),
            )}
          </span>
        </div>
      ) : null}

      {variant === "page" ? (
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          {t("storefront.cart.summaryTitle")}
        </h2>
      ) : null}

      <div className={variant === "drawer" ? "space-y-2" : "space-y-3"}>
        <div
          className={cn(
            "flex items-baseline justify-between gap-2",
            variant === "drawer" && "text-sm",
          )}
        >
          <span
            className={cn(
              "font-semibold text-foreground",
              variant === "page" ? "text-base" : "text-sm",
            )}
          >
            {t("storefront.cart.subtotalPrefix")} ({totalUnits}{" "}
            {totalUnits === 1
              ? t("storefront.cart.itemOne")
              : t("storefront.cart.itemMany")}
            ):
          </span>
          <CartAmountValue
            pending={pricesPending}
            updatingLabel={updatingLabel}
            className="text-base font-bold tabular-nums text-foreground"
          >
            {formatUsd(subtotal)}
          </CartAmountValue>
        </div>

        {offerApplies ? (
          <div
            className={cn(
              "flex items-baseline justify-between gap-2 text-[#2f6db3]",
              variant === "page" && "text-sm",
              variant === "drawer" && "text-xs",
            )}
          >
            <span className="font-semibold">
              {t("storefront.cart.offerDiscountLabel").replace(
                "{pct}",
                formatOfferPercentage(offerPercentage),
              )}
              :
            </span>
            <CartAmountValue
              pending={pricesPending}
              updatingLabel={updatingLabel}
              className="font-semibold tabular-nums"
            >
              {`−${formatUsd(discountUsd)}`}
            </CartAmountValue>
          </div>
        ) : null}

        {requiresQuote ? (
          <div
            role="status"
            className="rounded-xl border border-primary/25 border-l-[3px] border-l-primary bg-[color-mix(in_srgb,#357fd2_9%,white)] px-3.5 py-3 text-xs leading-relaxed shadow-sm"
          >
            <div className="flex items-start gap-1.5">
              <Info
                className="mt-px h-3.5 w-3.5 shrink-0 text-primary"
                strokeWidth={2.25}
                aria-hidden
              />
              <div className="min-w-0 space-y-1.5">
                <p className="font-semibold leading-snug break-words text-primary">
                  {t("storefront.cart.shippingQuoteTitle")}
                </p>
                <p className="leading-relaxed text-primary/85">
                  {t("storefront.cart.shippingQuoteDescription")}
                </p>
              </div>
            </div>
          </div>
        ) : retailFreeShipping ||
          (businessFreeShipping && shippingTotal === 0) ? (
          <div
            className={cn(
              "flex items-baseline justify-between gap-2",
              variant === "page" && "text-sm",
              variant === "drawer" && "text-xs",
            )}
          >
            <span className="font-semibold text-foreground">
              {t("storefront.cart.shippingFreeLabel")}:
            </span>
            <CartAmountValue
              pending={pricesPending}
              updatingLabel={updatingLabel}
              className="font-semibold tabular-nums text-foreground"
            >
              {formatUsd(0)}
            </CartAmountValue>
          </div>
        ) : (
          <>
            <div
              className={cn(
                "flex items-baseline justify-between gap-2",
                variant === "page" && "text-sm",
                variant === "drawer" && "text-xs",
              )}
            >
              <span className="font-semibold text-foreground">
                {t("storefront.cart.shippingBaseLabel")}:
              </span>
              <CartAmountValue
                pending={pricesPending}
                updatingLabel={updatingLabel}
                className="font-semibold tabular-nums text-foreground"
              >
                {formatUsd(shippingQuote?.baseRate ?? 0)}
              </CartAmountValue>
            </div>
            {hasSurchargeProducts &&
            (pricesPending || (shippingQuote?.surchargesTotal ?? 0) > 0) ? (
              <div
                className={cn(
                  "flex items-baseline justify-between gap-2",
                  variant === "page" && "text-sm",
                  variant === "drawer" && "text-xs",
                )}
              >
                <span className="font-semibold text-foreground">
                  {t("storefront.cart.shippingSurchargeLabel")}:
                </span>
                <CartAmountValue
                  pending={pricesPending}
                  updatingLabel={updatingLabel}
                  className="font-semibold tabular-nums text-foreground"
                >
                  {formatUsd(shippingQuote?.surchargesTotal ?? 0)}
                </CartAmountValue>
              </div>
            ) : null}
            <div
              className={cn(
                "flex items-baseline justify-between gap-2",
                variant === "page" && "text-sm",
                variant === "drawer" && "text-xs",
              )}
            >
              <span className="font-semibold text-foreground">
                {t("storefront.cart.shippingTotalLabel")}:
              </span>
              <CartAmountValue
                pending={pricesPending}
                updatingLabel={updatingLabel}
                className="font-semibold tabular-nums text-foreground"
              >
                {formatUsd(shippingTotal)}
              </CartAmountValue>
            </div>
            {(shippingQuote?.cameFreightSavings ?? 0) > 0 ? (
              <p className="text-xs leading-relaxed font-medium text-primary">
                {t("storefront.cart.cameFreightSavingsNote").replace(
                  "{amount}",
                  formatUsd(shippingQuote?.cameFreightSavings ?? 0),
                )}
              </p>
            ) : null}
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("storefront.cart.shippingEstimateNote")}
            </p>
          </>
        )}

        <div
          className={cn(
            "flex items-baseline justify-between gap-2 border-t border-border",
            variant === "drawer" ? "pt-2" : "pt-3",
          )}
        >
          <span
            className={cn(
              "font-semibold text-foreground",
              variant === "page" ? "text-lg" : "text-base sm:text-lg",
            )}
          >
            {t("storefront.cart.estimatedTotal")}:
          </span>
          <CartAmountValue
            pending={pricesPending}
            updatingLabel={updatingLabel}
            className={cn(
              "font-semibold tabular-nums text-foreground",
              variant === "page" ? "text-xl" : "text-lg sm:text-xl",
            )}
          >
            {formatUsd(orderTotal)}
          </CartAmountValue>
        </div>

        {/* Temporalmente oculto
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {t("storefront.cart.stripeInfo")}
        </p>
        */}
      </div>

      {variant === "page" || (variant === "drawer" && items.length > 0) ? (
        <div
          className={cn(
            variant === "drawer" && "-mx-4",
            variant === "page" && "-mx-4 sm:-mx-6 lg:-mx-6",
          )}
        >
          <div
            className="h-px w-full bg-border"
            role="separator"
            aria-label={t("storefront.cart.sectionSeparatorAria")}
          />
        </div>
      ) : null}

      {variant === "page" ? (
        <div className="flex flex-col gap-2 pt-2 md:flex-row lg:flex-col">
          {requiresQuote ? quoteButton : payButton}
          {pickupButton}
          <Link
            href="/products"
            className={cn(
              buttonVariants({ variant: "outline", size: "lg" }),
              "w-full rounded-xl md:flex-1 lg:h-10 lg:flex-none lg:w-full",
            )}
          >
            {t("storefront.cart.continueShopping")}
          </Link>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className={cn(
              "w-full gap-2 rounded-xl",
              "md:flex-1 lg:h-10 lg:flex-none lg:w-full",
            )}
            disabled={
              loading ||
              items.length === 0 ||
              productsLoadFailed ||
              hasUnresolvedProducts ||
              pricesPending ||
              quotePdfLoading
            }
            onClick={() => void downloadQuote()}
          >
            {quotePdfLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {t("storefront.cart.downloadQuotePending")}
              </>
            ) : (
              <>
                <FileDown className="h-4 w-4" aria-hidden />
                {t("storefront.cart.downloadQuote")}
              </>
            )}
          </Button>
        </div>
      ) : null}

      {variant === "drawer" && items.length > 0 ? (
        /**
         * Acciones del pie fijo en rejilla 2×2 en el teléfono (revisión
         * UX 2026-12-18): apiladas en columna el pie medía ~430 px y
         * dejaba una rendija de scroll de ~150-230 px donde la sección
         * «Completa tu compra» solo asomaba el título, tapada por el pie.
         * En rejilla el bloque baja a la mitad y el área con scroll
         * recupera el espacio para ver y alcanzar los recomendados.
         * Desde `sm` vuelve la columna de siempre.
         */
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-col">
          <Button
            type="button"
            variant="outline"
            className="h-8 w-full rounded-xl max-sm:px-2 max-sm:text-[13px]"
            onClick={onContinueShopping}
          >
            {t("storefront.cart.continueShopping")}
          </Button>
          {requiresQuote ? quoteButton : payButton}
          <Button
            type="button"
            variant="outline"
            className="h-8 w-full gap-2 rounded-xl max-sm:px-2 max-sm:text-[13px] [&_svg]:max-sm:hidden"
            disabled={
              loading ||
              items.length === 0 ||
              productsLoadFailed ||
              hasUnresolvedProducts ||
              pricesPending ||
              quotePdfLoading
            }
            onClick={() => void downloadQuote()}
          >
            {quotePdfLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {t("storefront.cart.downloadQuotePending")}
              </>
            ) : (
              <>
                <FileDown className="h-4 w-4" aria-hidden />
                {t("storefront.cart.downloadQuote")}
              </>
            )}
          </Button>
          <Link
            href="/cart"
            onClick={onContinueShopping}
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-8 w-full rounded-xl max-sm:px-2 max-sm:text-[13px]",
            )}
          >
            {t("storefront.cart.viewFullCart")}
          </Link>
        </div>
      ) : null}

      {variant === "drawer" && items.length > 0 && pickupButton ? (
        <div className="flex flex-col gap-2">{pickupButton}</div>
      ) : null}

      {!requiresQuote && (variant === "page" || items.length > 0) ? (
        <ProductPaymentHoldNotice
          className="pt-1"
          compact={variant === "drawer"}
        />
      ) : null}
    </div>
  );
}
