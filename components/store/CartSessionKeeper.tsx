"use client";

import { gcCartTouch } from "@/lib/store-cart";
import { useEffect } from "react";

/**
 * Mantiene viva la ventana del carrito mientras el visitante está en las
 * pantallas de cuenta (registro/login): renueva al montar, periódicamente
 * y al recuperar el foco, para que crear la cuenta no le cueste el carrito.
 */
export function CartSessionKeeper() {
  useEffect(() => {
    gcCartTouch();
    const interval = setInterval(gcCartTouch, 4 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") gcCartTouch();
    };
    window.addEventListener("focus", gcCartTouch);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", gcCartTouch);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return null;
}
