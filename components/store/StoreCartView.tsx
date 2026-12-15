"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { CartProductsLoadError } from "@/components/store/CartProductsLoadError";
import { StoreCartClearButton } from "@/components/store/StoreCartClearButton";
import { StoreCartCompatibles } from "@/components/store/StoreCartCompatibles";
import { StoreCartLineItems } from "@/components/store/StoreCartLineItems";
import { StoreCartOrderSummary } from "@/components/store/StoreCartOrderSummary";
import { ManualQuoteShippingAddressSlideOver } from "@/components/store/ManualQuoteShippingAddressSlideOver";
import { RecentlyViewedRail } from "@/components/store/RecentlyViewedRail";
import { ReorderResultBanner } from "@/components/store/ReorderResultBanner";
import { useCartProductsMap } from "@/components/store/useCartProductsMap";
import { useGcCart } from "@/components/store/useGcCart";
import { useManualQuoteSubmit } from "@/components/store/useManualQuoteSubmit";
import { useRunCartMutation } from "@/components/store/useRunCartMutation";
import { buttonVariants } from "@/components/ui/button-variants";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import { cn } from "@/utils/cn";
import { ArrowRight, Loader2, ShoppingBasket, Truck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

export function StoreCartView({
  tier,
  isGuest = false,
}: {
  tier: StorefrontPriceTier;
  /** Sin sesión iniciada: el resumen muestra el cartel de crear cuenta. */
  isGuest?: boolean;
}) {
  const { t } = useI18n();
  const items = useGcCart();
  const ids = items.map((i) => i.productId);
  const { productsById, loading, loadError, retry } = useCartProductsMap(ids);
  const { mutationPending, runCartMutation } = useRunCartMutation();
  const listBusy = loading || mutationPending;
  /** Empieza en true para no pintar el listado un frame antes que los importes. */
  const [summaryPending, setSummaryPending] = useState(true);
  const [addressOpen, setAddressOpen] = useState(false);
  const { quoteLoading, submitManualQuote } = useManualQuoteSubmit(items);

  useEffect(() => {
    if (items.length === 0) setAddressOpen(false);
  }, [items.length]);

  /**
   * El carrito vive en localStorage: el primer pintado siempre llega con
   * la lista vacía y, sin esta guarda, el cliente con productos veía
   * «Tu carrito está vacío» unos segundos antes de ver sus artículos
   * (revisión UX 2026-12-15). Hasta hidratar se pinta un hueco neutro.
   */
  const [cartHydrated, setCartHydrated] = useState(false);
  useEffect(() => {
    setCartHydrated(true);
  }, []);

  if (!cartHydrated && items.length === 0) {
    return (
      <div
        aria-busy="true"
        className="flex min-h-[16rem] flex-col items-center justify-center py-10 md:py-14"
      >
        <Loader2
          className="h-8 w-8 animate-spin text-muted-foreground"
          aria-hidden
        />
        <span className="sr-only">{t("common.loading")}</span>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <>
        <ReorderResultBanner />
        <div className="flex flex-col items-center justify-center py-10 text-center md:py-14">
        <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-2xl border border-border/60 bg-white/60 shadow-inner">
          <ShoppingBasket
            className="h-10 w-10 text-muted-foreground"
            strokeWidth={1.25}
          />
        </div>
        <h1 className="text-lg font-semibold text-foreground">
          {t("storefront.cart.emptyTitle")}
        </h1>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">
          {t("storefront.cart.emptyDescription")}
        </p>
        <Link
          href="/products"
          className={cn(
            buttonVariants({ variant: "default" }),
            "mt-6 h-11 rounded-xl px-6",
          )}
        >
          {t("storefront.cart.continueShopping")}
        </Link>
        {/*
          Mejora UI 2026-12-14: el estado vacío quedaba como un callejón
          con un solo botón y una gran franja gris muerta hasta el pie.
          Se añade la condición de envío gratis (hecho comercial real de
          la tienda) como texto con icono, sin forma de botón, y una
          salida secundaria de texto hacia Servicios/asesor.
          Corrección UI 2026-12-15 (ronda 4): la pista de envío gratis
          del cliente final (desde $149) no aplica a las cuentas de
          compañía, así que a ese nivel no se muestra. Regla nueva de
          Jose (2026-12-15): las compañías tienen su propio umbral,
          envío gratis desde $1,000, y el carrito vacío les muestra su
          versión de la pista en vez de dejarlas sin nota.
        */}
        {tier === "client" ? (
          <p className="mt-6 inline-flex items-center gap-2 text-sm text-muted-foreground">
            <Truck className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            {t("storefront.cart.emptyShippingHint")}
          </p>
        ) : tier === "business" ? (
          <p className="mt-6 inline-flex items-center gap-2 text-sm text-muted-foreground">
            <Truck className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            {t("storefront.cart.emptyShippingHintBusiness")}
          </p>
        ) : null}
        <Link
          href="/services"
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary transition hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 rounded-md"
        >
          {t("storefront.cart.emptyAdvisorPrompt")}
          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
        </Link>
        </div>
        {/*
          Vistos recientemente (mejora UX 2026-12-14, ronda 2): el
          carrito vacío deja de ser un callejón sin salida para el
          cliente que venía comparando fichas: su historial le
          devuelve los productos que ya vio. Sin historial, el riel
          no pinta nada.
        */}
        <div className="mx-auto w-full max-w-7xl px-4 pb-10 text-left sm:px-6 lg:px-8">
          <RecentlyViewedRail priceTier={tier} />
        </div>
      </>
    );
  }

  const productsLoadFailed = Boolean(loadError) && !loading;

  if (productsLoadFailed) {
    return (
      <CartProductsLoadError
        error={loadError}
        onRetry={retry}
        variant="panel"
      />
    );
  }

  return (
    <>
      <ReorderResultBanner />
      <div className="mx-auto grid max-w-7xl gap-5 px-4 py-4 sm:px-6 sm:py-6 md:gap-6 lg:grid-cols-12 lg:gap-8 lg:px-8 lg:py-10">
      <div className={cn("space-y-3 lg:col-span-8")}>
        <div className="flex justify-end">
          <StoreCartClearButton runCartMutation={runCartMutation} />
        </div>
        <StoreCartLineItems
          items={items}
          productsById={productsById}
          loading={loading}
          mutationPending={mutationPending}
          summaryPending={summaryPending}
          runCartMutation={runCartMutation}
          tier={tier}
        />
        <StoreCartCompatibles items={items} tier={tier} />
        <div
          className="h-px bg-border lg:hidden"
          role="separator"
          aria-label={t("storefront.cart.sectionSeparatorAria")}
        />
      </div>

      <aside className="lg:col-span-4 lg:sticky lg:top-24 transition-all duration-300">
        <StoreCartOrderSummary
          items={items}
          productsById={productsById}
          loading={listBusy}
          productsLoadFailed={Boolean(loadError)}
          tier={tier}
          isGuest={isGuest}
          variant="page"
          onUiPendingChange={setSummaryPending}
          onQuoteAddressRequest={() => setAddressOpen(true)}
        />
      </aside>

      <ManualQuoteShippingAddressSlideOver
        open={addressOpen}
        onClose={() => setAddressOpen(false)}
        submitting={quoteLoading}
        onSubmit={submitManualQuote}
      />
      </div>
      {/*
        Vistos recientemente (mejora UX 2026-12-14, ronda 2): bajo
        el carrito, el historial del visitante le recuerda lo demás
        que estuvo mirando antes de decidir.
      */}
      <div className="mx-auto w-full max-w-7xl px-4 pb-10 sm:px-6 lg:px-8">
        <RecentlyViewedRail priceTier={tier} />
      </div>
    </>
  );
}
