"use client";

import { useEffect } from "react";
import { toast } from "react-toastify";
import { CheckCircle2 } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { GC_CART_ADDED_EVENT, GC_CART_OPEN_EVENT } from "@/lib/store-cart";

const CART_ADDED_TOAST_ID = "gc-cart-added";

/**
 * Aviso breve al agregar un producto: confirma sin sacar al cliente de la
 * compra (el cajón ya no se abre solo). La acción «Ver carrito» sí abre el
 * cajón, reutilizando el evento que ya escuchan los encabezados.
 */
export function CartAddedToast() {
  const { t } = useI18n();

  useEffect(() => {
    function handleAdded() {
      toast.success(
        <div className="flex items-center gap-2.5 pr-1">
          <CheckCircle2
            className="h-5 w-5 shrink-0 text-primary"
            aria-hidden
          />
          <span className="text-sm font-medium text-foreground">
            {t("storefront.cart.addedToCart")}
          </span>
          <button
            type="button"
            className="ml-1 shrink-0 text-sm font-semibold text-primary underline-offset-2 hover:underline"
            onClick={() => {
              window.dispatchEvent(new CustomEvent(GC_CART_OPEN_EVENT));
              toast.dismiss(CART_ADDED_TOAST_ID);
            }}
          >
            {t("storefront.cart.viewCart")}
          </button>
        </div>,
        {
          toastId: CART_ADDED_TOAST_ID,
          autoClose: 10000,
          pauseOnHover: true,
          closeOnClick: false,
          icon: false,
          // Clase propia: globals.css pinta solo en este aviso la barra de
          // progreso en el azul primario del sitio (ver .gc-cart-added-toast).
          className: "gc-cart-added-toast",
        },
      );
    }
    window.addEventListener(GC_CART_ADDED_EVENT, handleAdded);
    return () => window.removeEventListener(GC_CART_ADDED_EVENT, handleAdded);
  }, [t]);

  return null;
}
