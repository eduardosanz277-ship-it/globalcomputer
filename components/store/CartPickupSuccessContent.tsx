"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { StoreOrderNumberCard } from "@/components/store/StoreOrderNumberCard";
import { buttonVariants } from "@/components/ui/button-variants";
import { GC_PICKUP_ORDER_NUMBER_KEY } from "@/lib/pickup-order-success";
import { cn } from "@/utils/cn";
import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

function readStoredOrderNumber(): string | null {
  try {
    const stored = sessionStorage.getItem(GC_PICKUP_ORDER_NUMBER_KEY);
    return stored?.trim() ? stored.trim() : null;
  } catch {
    return null;
  }
}

type Props = {
  isLoggedIn: boolean;
};

const actionButtonClassName =
  "w-full rounded-xl sm:w-auto sm:min-w-[12rem]";

/** Contenido de éxito de la orden de recogida en tienda. */
export function CartPickupSuccessContent({ isLoggedIn }: Props) {
  const { t, locale } = useI18n();
  const [orderNumber, setOrderNumber] = useState<string | null>(null);

  useEffect(() => {
    document.title = t("storefront.pickupSuccess.metaTitle");
  }, [locale, t]);

  useEffect(() => {
    // No borrar al leer: evita pérdida por remount (Strict Mode) o refresh.
    setOrderNumber(readStoredOrderNumber());
  }, []);

  const viewOrderHref = isLoggedIn
    ? "/profile?tab=orders"
    : orderNumber
      ? `/order-lookup?order=${encodeURIComponent(orderNumber)}`
      : "/order-lookup";

  return (
    <div className="mx-auto max-w-lg text-center">
      <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <CheckCircle2 className="h-9 w-9" strokeWidth={1.75} aria-hidden />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">
        {t("storefront.pickupSuccess.heading")}
      </h1>
      <p className="mt-3 text-base font-medium leading-relaxed text-foreground">
        {t("storefront.pickupSuccess.description")}
      </p>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {isLoggedIn
          ? t("storefront.pickupSuccess.loggedInHint")
          : t("storefront.pickupSuccess.guestHint")}
      </p>
      {orderNumber ? <StoreOrderNumberCard orderNumber={orderNumber} /> : null}
      <div className="mt-8 flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center">
        <Link
          href={viewOrderHref}
          className={cn(
            buttonVariants({ variant: "default" }),
            actionButtonClassName,
          )}
        >
          {t("storefront.cartSuccess.viewOrder")}
        </Link>
        <Link
          href="/products"
          className={cn(
            buttonVariants({ variant: "outline" }),
            actionButtonClassName,
          )}
        >
          {t("storefront.cart.continueShopping")}
        </Link>
      </div>
    </div>
  );
}
