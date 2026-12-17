"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { resolveClientLocale } from "@/lib/i18n/client-locale";
import {
  GC_CART_ADDED_EVENT,
  gcCartClear,
  gcCartRead,
  type GcCartItem,
} from "@/lib/store-cart";
import { Check, Copy, Link2, Loader2, Store } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

const TEXTS = {
  es: {
    title: "Orden creada por el personal",
    subtitle:
      "Estás armando esta orden para {name}, con los precios de su cuenta. También puedes usar el botón Pagar normal: entra al pago como este cliente.",
    pickup: "Crear orden para recoger en tienda (paga en tienda)",
    link: "Crear enlace de pago de Shopify",
    empty: "El carrito está vacío: agrega los productos del cliente y vuelve aquí.",
    items: "{count} artículo(s) en el carrito",
    pickupDone:
      "Orden {number} creada en la cuenta del cliente: recoger en tienda, sin pago. Queda pendiente de confirmación, como las demás recogidas.",
    linkDone: "Enlace de pago creado para la orden {number}. Envíalo al cliente por WhatsApp o correo, o ábrelo tú para cobrar por teléfono con su tarjeta:",
    copy: "Copiar enlace",
    copied: "Copiado",
    open: "Abrir enlace",
    error: "No se pudo crear la orden. Inténtalo de nuevo.",
  },
  en: {
    title: "Staff-created order",
    subtitle:
      "You are building this order for {name}, at their account prices. You can also use the normal Pay button: it checks out as this client.",
    pickup: "Create pickup order (pays in store)",
    link: "Create Shopify payment link",
    empty: "The cart is empty: add the client's products and come back here.",
    items: "{count} item(s) in the cart",
    pickupDone:
      "Order {number} created in the client's account: pickup in store, no payment. It stays pending confirmation, like other pickups.",
    linkDone: "Payment link created for order {number}. Send it to the client by WhatsApp or email, or open it yourself to charge their card by phone:",
    copy: "Copy link",
    copied: "Copied",
    open: "Open link",
    error: "The order could not be created. Please try again.",
  },
} as const;

/**
 * Acciones de cobro de la súper cuenta dentro del carrito, visibles
 * SOLO cuando el personal está actuando por un cliente: todas las
 * formas de pago quedan habilitadas para cualquier cliente (empresa
 * o final) cuando la orden la crea el personal.
 */
export function StaffOrderActions({ clientName }: { clientName: string }) {
  const { locale } = useI18n();
  const t = TEXTS[locale === "en" ? "en" : "es"];
  const [items, setItems] = useState<GcCartItem[]>([]);
  const [busy, setBusy] = useState<"pickup" | "link" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickupDone, setPickupDone] = useState<string | null>(null);
  const [linkDone, setLinkDone] = useState<{ number: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(() => {
    setItems(gcCartRead());
  }, []);

  useEffect(() => {
    refresh();
    const onChange = () => refresh();
    window.addEventListener("gc-cart-changed", onChange);
    window.addEventListener(GC_CART_ADDED_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener("gc-cart-changed", onChange);
      window.removeEventListener(GC_CART_ADDED_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [refresh]);

  async function createPickup() {
    const current = gcCartRead();
    if (busy || current.length === 0) return;
    setBusy("pickup");
    setError(null);
    setLinkDone(null);
    try {
      const res = await fetch("/api/site-orders/pickup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: current.map((i) => ({ productId: i.productId, qty: i.qty })),
          locale: resolveClientLocale(locale),
        }),
      });
      const data = (await res.json()) as {
        order?: { order_number?: string };
        error?: string;
      };
      if (!res.ok || !data.order) throw new Error(data.error ?? t.error);
      await gcCartClear();
      setPickupDone(String(data.order.order_number ?? ""));
    } catch (e) {
      setError(e instanceof Error ? e.message : t.error);
    } finally {
      setBusy(null);
    }
  }

  async function createLink() {
    const current = gcCartRead();
    if (busy || current.length === 0) return;
    setBusy("link");
    setError(null);
    setPickupDone(null);
    setCopied(false);
    try {
      const res = await fetch("/api/staff/payment-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: current.map((i) => ({
            productId: i.productId,
            qty: i.qty,
            ...(i.variantSku ? { variantSku: i.variantSku } : {}),
            ...(i.variantOptions ? { variantOptions: i.variantOptions } : {}),
          })),
          locale: resolveClientLocale(locale),
        }),
      });
      const data = (await res.json()) as {
        orderNumber?: string;
        invoiceUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.invoiceUrl) throw new Error(data.error ?? t.error);
      await gcCartClear();
      setLinkDone({ number: String(data.orderNumber ?? ""), url: data.invoiceUrl });
    } catch (e) {
      setError(e instanceof Error ? e.message : t.error);
    } finally {
      setBusy(null);
    }
  }

  async function copyLink() {
    if (!linkDone) return;
    try {
      await navigator.clipboard.writeText(linkDone.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="rounded-2xl border border-primary/30 bg-primary/[0.05] px-4 py-4 sm:px-5">
      <h2 className="text-base font-bold text-foreground">{t.title}</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        {t.subtitle.replace("{name}", clientName)}
      </p>

      {items.length === 0 && !pickupDone && !linkDone ? (
        <p className="mt-3 text-sm text-muted-foreground">{t.empty}</p>
      ) : null}
      {items.length > 0 ? (
        <p className="mt-3 text-sm font-medium text-foreground">
          {t.items.replace("{count}", String(items.reduce((s, i) => s + i.qty, 0)))}
        </p>
      ) : null}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => void createPickup()}
          disabled={busy !== null || items.length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
        >
          {busy === "pickup" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Store className="h-4 w-4" aria-hidden />
          )}
          {t.pickup}
        </button>
        <button
          type="button"
          onClick={() => void createLink()}
          disabled={busy !== null || items.length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-primary/40 bg-background px-4 py-2.5 text-sm font-semibold text-primary transition hover:bg-primary/[0.07] disabled:opacity-50"
        >
          {busy === "link" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Link2 className="h-4 w-4" aria-hidden />
          )}
          {t.link}
        </button>
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {pickupDone ? (
        <p className="mt-3 rounded-lg bg-primary/10 px-3 py-2 text-sm font-medium text-primary">
          {t.pickupDone.replace("{number}", pickupDone)}
        </p>
      ) : null}
      {linkDone ? (
        <div className="mt-3 rounded-lg bg-primary/10 px-3 py-2">
          <p className="text-sm font-medium text-primary">
            {t.linkDone.replace("{number}", linkDone.number)}
          </p>
          <p className="mt-1 break-all text-sm text-foreground">{linkDone.url}</p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => void copyLink()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[13px] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden />
              )}
              {copied ? t.copied : t.copy}
            </button>
            <a
              href={linkDone.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center rounded-lg border border-primary/40 px-3 py-1.5 text-[13px] font-semibold text-primary hover:bg-primary/[0.07]"
            >
              {t.open}
            </a>
          </div>
        </div>
      ) : null}
    </section>
  );
}
