"use client";

import { StoreCartClearButton } from "@/components/store/StoreCartClearButton";
import { StoreCartCompatibles } from "@/components/store/StoreCartCompatibles";
import { StoreCartLineItems } from "@/components/store/StoreCartLineItems";
import { CartProductsLoadError } from "@/components/store/CartProductsLoadError";
import { ManualQuoteShippingAddressForm } from "@/components/store/ManualQuoteShippingAddressForm";
import { StoreCartOrderSummary } from "@/components/store/StoreCartOrderSummary";
import { useCartProductsMap } from "@/components/store/useCartProductsMap";
import { useGcCart } from "@/components/store/useGcCart";
import { useManualQuoteSubmit } from "@/components/store/useManualQuoteSubmit";
import { useRunCartMutation } from "@/components/store/useRunCartMutation";
import { useI18n } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { SlideOver, SlideOverFooter } from "@/components/ui/slide-over";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import { cn } from "@/utils/cn";
import { Loader2, ShoppingBasket } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

const ADDRESS_FORM_ID = "cart-drawer-quote-address-form";

type DrawerStep = "cart" | "address";

export function StoreCartDrawer({
  open,
  onClose,
  tier,
  isGuest = false,
}: {
  open: boolean;
  onClose: () => void;
  tier: StorefrontPriceTier;
  /** Sin sesión iniciada: el resumen muestra el cartel de crear cuenta. */
  isGuest?: boolean;
}) {
  const { t } = useI18n();
  const items = useGcCart();
  const ids = items.map((i) => i.productId);
  /**
   * Antes de hidratar desde localStorage la lista llega vacía y el
   * cajón pintaba «Tu carrito está vacío» un instante aunque hubiera
   * productos (revisión UX 2026-12-15): ese primer estado no cuenta
   * como vacío.
   */
  const [cartHydrated, setCartHydrated] = useState(false);
  useEffect(() => {
    setCartHydrated(true);
  }, []);
  const isCartEmpty = cartHydrated && items.length === 0;
  const drawerActive = open && !isCartEmpty;

  const { productsById, loading, loadError, retry } = useCartProductsMap(ids, {
    enabled: drawerActive,
  });
  const { mutationPending, runCartMutation } = useRunCartMutation();
  const listBusy = loading || mutationPending;
  const [summaryPending, setSummaryPending] = useState(true);
  const [step, setStep] = useState<DrawerStep>("cart");
  const { quoteLoading, submitManualQuote } = useManualQuoteSubmit(items);

  const productsLoadFailed = Boolean(loadError) && !loading;
  const showCartLoading = drawerActive && loading && !loadError;
  const showCartReady = drawerActive && !loading && !loadError;
  const showAddressStep =
    showCartReady && step === "address" && !productsLoadFailed;
  /** Paso del carrito visible: el contenido va en zonas con scroll propio. */
  const showCartStep = showCartReady && step === "cart";

  useEffect(() => {
    if (!open) setStep("cart");
  }, [open]);

  useEffect(() => {
    if (isCartEmpty && step === "address") setStep("cart");
  }, [isCartEmpty, step]);

  function handleClose() {
    if (quoteLoading) return;
    setStep("cart");
    onClose();
  }

  /**
   * Altura del panel (revisión UX 2026-12-18, defecto reportado por Jose
   * en su teléfono): `h-dvh` en vez del `h-full` del SlideOver. En el
   * navegador móvil el 100% se mide contra el viewport de layout, que
   * puede ser más alto que el área visible con las barras del navegador,
   * y la columna (encabezado / scroll / pie fijo) se repartía sobre esa
   * altura fantasma: el pie fijo caía encima del final del contenido y
   * la sección «Completa tu compra» quedaba tapada a mitad, sin forma de
   * llegar a sus productos con scroll. Con dvh el panel mide exactamente
   * lo visible. El `pb-8` del contenido da aire al final del scroll para
   * que el último recomendado no quede pegado al borde del pie fijo.
   *
   * Zonas con scroll propio (revisión UX 2026-12-18, segundo defecto de
   * Jose con video): con un solo scroll, bajar a «Completa tu compra»
   * escondía los artículos del carrito. En el paso del carrito el área
   * de contenido deja de scrollear como bloque (`py-0`, raíz `h-full`) y
   * se reparte en zonas: artículos en su zona visible (con su propio
   * scroll interno solo si la lista es larga, tope 42% del alto),
   * «Vaciar carrito» fijo entre zonas, y «Completa tu compra» en una
   * zona con scroll independiente que ocupa el resto. Así, con un
   * artículo, el artículo y los recomendados conviven en pantalla y
   * explorar los recomendados no esconde el carrito. El pie con
   * totales y botones ya era fijo en el SlideOver y no se toca.
   */
  return (
    <SlideOver
      open={open}
      onClose={handleClose}
      closeLabel={t("common.closePanel")}
      title={
        showAddressStep
          ? t("storefront.cart.quoteAddressTitle")
          : t("storefront.cart.drawerTitle")
      }
      description={
        showAddressStep
          ? t("storefront.cart.quoteAddressDescription")
          : t("storefront.cart.drawerDescription")
      }
      panelClassName="z-[100] h-dvh w-full sm:max-w-md"
      contentAriaLabel={
        showAddressStep
          ? t("storefront.cart.quoteAddressTitle")
          : t("storefront.cart.drawerContentAria")
      }
      contentClassName={
        showCartStep ? "bg-muted/90 py-0" : "bg-muted/90 py-3 pb-8"
      }
      footer={
        isCartEmpty || productsLoadFailed || showCartLoading ? null : showAddressStep ? (
          <SlideOverFooter className="flex-col items-stretch gap-0 border-t-0 bg-muted/10 px-4 pb-5 pt-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                disabled={quoteLoading}
                className="w-full rounded-xl sm:flex-1"
                onClick={() => setStep("cart")}
              >
                {t("storefront.cart.quoteAddressBack")}
              </Button>
              <Button
                type="submit"
                form={ADDRESS_FORM_ID}
                disabled={quoteLoading}
                className="w-full gap-2 rounded-xl sm:flex-1"
              >
                {quoteLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("common.loading")}…
                  </>
                ) : (
                  t("storefront.cart.quoteAddressContinue")
                )}
              </Button>
            </div>
          </SlideOverFooter>
        ) : showCartReady ? (
          <SlideOverFooter className="flex-col items-stretch gap-0 border-t-0 bg-background px-4 py-2.5">
            <StoreCartOrderSummary
              items={items}
              productsById={productsById}
              loading={listBusy}
              productsLoadFailed={false}
              tier={tier}
              variant="drawer"
              isGuest={isGuest}
              onGuestBannerNavigate={handleClose}
              panelOpen={open && step === "cart"}
              onContinueShopping={handleClose}
              onUiPendingChange={setSummaryPending}
              onQuoteAddressRequest={() => setStep("address")}
            />
          </SlideOverFooter>
        ) : null
      }
    >
      {isCartEmpty ? (
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-2xl border border-border/60 bg-white/60">
            <ShoppingBasket
              className="h-10 w-10 text-muted-foreground"
              strokeWidth={1.25}
            />
          </div>
          <p className="text-sm font-medium text-foreground">
            {t("storefront.cart.emptyTitle")}
          </p>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            {t("storefront.cart.emptyDescription")}
          </p>
          <Link
            href="/products"
            onClick={handleClose}
            className={cn(
              buttonVariants({ variant: "default" }),
              "mt-5 h-11 rounded-xl px-6",
            )}
          >
            {t("storefront.cart.continueShopping")}
          </Link>
        </div>
      ) : productsLoadFailed ? (
        <CartProductsLoadError
          error={loadError}
          onRetry={retry}
          variant="panel"
        />
      ) : showAddressStep ? (
        <ManualQuoteShippingAddressForm
          formId={ADDRESS_FORM_ID}
          active={open && step === "address"}
          submitting={quoteLoading}
          onSubmit={submitManualQuote}
        />
      ) : showCartLoading ? (
        <div className="space-y-2.5">
          <StoreCartLineItems
            items={items}
            productsById={{}}
            loading
            mutationPending={false}
            summaryPending={false}
            runCartMutation={runCartMutation}
            tier={tier}
            dense
            onProductNavigate={handleClose}
          />
        </div>
      ) : (
        <div className="flex h-full min-h-0 flex-col gap-2.5 py-3">
          <div className="max-h-[42%] shrink overflow-y-auto overscroll-y-contain">
            <StoreCartLineItems
              items={items}
              productsById={productsById}
              loading={false}
              mutationPending={mutationPending}
              summaryPending={summaryPending}
              runCartMutation={runCartMutation}
              tier={tier}
              dense
              onProductNavigate={handleClose}
            />
          </div>
          <div className="flex shrink-0 justify-end px-1">
            <StoreCartClearButton runCartMutation={runCartMutation} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain pb-2">
            <StoreCartCompatibles
              items={items}
              tier={tier}
              enabled={drawerActive}
              onProductNavigate={handleClose}
              maxVisible={3}
              notifyAdded={false}
            />
          </div>
        </div>
      )}
    </SlideOver>
  );
}
