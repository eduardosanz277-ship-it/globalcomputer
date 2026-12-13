"use client";

import { cartLineUnitPrice } from "@/components/store/cart-line-price";
import { formatUsd } from "@/components/store/store-cart-format";
import { useI18n } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { trackMetaAddToCart } from "@/lib/analytics/meta-pixel";
import { gcCartAddProduct, type GcCartItem } from "@/lib/store-cart";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import {
  storefrontPrimaryImageUrl,
  storefrontProductDisplayName,
  type StorefrontProduct,
} from "@/modules/catalog/storefront-product.shared";
import { ImageOff, Plus } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

/**
 * Sugerencias de compatibilidad en el carrito: accesorios documentados por el
 * fabricante para los productos que el cliente ya lleva (tabla
 * product_accessories), que todavía no están en el carrito.
 */
export function StoreCartCompatibles({
  items,
  tier,
  enabled = true,
  onProductNavigate,
  maxVisible,
  notifyAdded = true,
}: {
  items: GcCartItem[];
  tier: StorefrontPriceTier;
  enabled?: boolean;
  onProductNavigate?: () => void;
  /** Límite de sugerencias pintadas (el cajón pasa 3 para quedar compacto). */
  maxVisible?: number;
  /**
   * El cajón pasa `false`: agregar desde sus sugerencias no muestra el aviso
   * «Añadido al carrito» porque el cajón ya está abierto.
   */
  notifyAdded?: boolean;
}) {
  const { t, locale } = useI18n();
  const idsKey = useMemo(
    () => [...new Set(items.map((i) => i.productId))].sort().join(","),
    [items],
  );
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [addingId, setAddingId] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !idsKey) {
      setProducts([]);
      return;
    }
    let cancelled = false;
    fetch(`/api/carrito/compatibles?ids=${encodeURIComponent(idsKey)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json().catch(() => null)) as {
          products?: StorefrontProduct[];
        } | null;
      })
      .then((data) => {
        if (cancelled || !data) return;
        setProducts(data.products ?? []);
      })
      .catch(() => {
        if (!cancelled) setProducts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, idsKey]);

  const inCart = useMemo(
    () => new Set(items.map((i) => i.productId)),
    [items],
  );
  const visibleAll = products.filter(
    (p) => !inCart.has(p.id) && cartLineUnitPrice(p, tier) > 0,
  );
  const visible =
    typeof maxVisible === "number" ? visibleAll.slice(0, maxVisible) : visibleAll;
  if (visible.length === 0) return null;

  async function handleAdd(productId: string) {
    setAddingId(productId);
    try {
      await gcCartAddProduct(productId, 1, undefined, { notifyAdded });
      const added = products.find((p) => p.id === productId);
      trackMetaAddToCart({
        contentId: added?.sku ?? productId,
        contentName: added
          ? storefrontProductDisplayName(added, locale)
          : undefined,
        value: added ? cartLineUnitPrice(added, tier) : undefined,
        numItems: 1,
      });
      setProducts((current) => current.filter((p) => p.id !== productId));
    } finally {
      setAddingId(null);
    }
  }

  return (
    <section
      aria-label={t("storefront.cart.compatiblesTitle")}
      className="rounded-2xl border border-border/50 bg-card p-3 shadow-soft"
    >
      <h3 className="text-sm font-semibold text-foreground">
        {t("storefront.cart.compatiblesTitle")}
      </h3>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {t("storefront.cart.compatiblesSubtitle")}
      </p>
      <ul className="mt-2.5 space-y-2">
        {visible.map((product) => {
          const img = storefrontPrimaryImageUrl(product);
          const unit = cartLineUnitPrice(product, tier);
          return (
            <li key={product.id} className="flex items-center gap-3">
              <Link
                href={`/products/${product.slug}`}
                onClick={onProductNavigate}
                className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-muted/50"
              >
                {img ? (
                  <Image
                    src={img}
                    alt=""
                    fill
                    className="object-cover"
                    sizes="48px"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                    <ImageOff className="h-5 w-5 opacity-50" strokeWidth={1.25} aria-hidden />
                  </span>
                )}
              </Link>
              <div className="min-w-0 flex-1">
                <Link
                  href={`/products/${product.slug}`}
                  onClick={onProductNavigate}
                  className="block truncate text-sm font-medium text-foreground hover:underline"
                >
                  {storefrontProductDisplayName(product, locale)}
                </Link>
                <p className="text-sm font-semibold text-primary">
                  {formatUsd(unit)}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0 gap-1 rounded-xl"
                disabled={addingId === product.id}
                onClick={() => handleAdd(product.id)}
              >
                <Plus className="h-4 w-4" aria-hidden />
                {t("storefront.cart.compatiblesAdd")}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
