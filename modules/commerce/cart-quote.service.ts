import { randomInt } from "node:crypto";
import { cartLineUnitPrice } from "@/components/store/cart-line-price";
import { getPublicSiteOffer } from "@/lib/site-offer.server";
import { computeSiteOfferOnSubtotal } from "@/lib/site-offer-discount";
import {
  resolveStorefrontPriceTier,
  resolveStorefrontUnitPrice,
  type StorefrontPriceTier,
} from "@/lib/storefront-pricing";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import {
  findStorefrontVariantBySku,
  storefrontProductDisplayName,
  STOREFRONT_VARIANT_OPTION_KEYS,
} from "@/modules/catalog/storefront-product.shared";
import { getStorefrontProductsByIds } from "@/modules/catalog/storefront-products.service";
import { quoteShippingService } from "@/modules/shipping/shipping.service";
import type { ShippingQuoteLineInput } from "@/modules/shipping/shipping.types";

/**
 * Cotización formal en PDF desde el carrito (punto 2 de la revisión UX,
 * aprobado por Jose el 2026-12-06): el comprador descarga su cotización con
 * los precios de SU perfil (compañía → precio de compañía; cliente final e
 * invitado → precio público). Los importes se calculan en el servidor contra
 * el catálogo vivo, igual que el resumen del carrito, y el PDF los lleva
 * como números fijos. Nunca se expone ningún costo de proveedor: las únicas
 * cifras son los precios de venta del nivel que corresponde.
 */

/**
 * Impuesto que cobra el checkout de Shopify de la tienda: Florida State Tax
 * 6% + Miami Dade County Tax 1% = 7% sobre la mercancía (verificado en las
 * órdenes reales #1001 y #1002 de Shopify, 2026-12-06). La cotización aplica
 * la misma tasa para que el total coincida con lo que el cliente pagará.
 */
export const CART_QUOTE_TAX_RATE = 0.07;

/** Vigencia de la cotización en días (la misma que usa el negocio al cotizar). */
export const CART_QUOTE_VALID_DAYS = 15;

export class CartQuoteError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export type CartQuoteItemInput = {
  productId: string;
  qty: number;
  variantSku?: string;
};

export type CartQuoteLine = {
  name: string;
  sku: string;
  variantLabel: string | null;
  qty: number;
  unitPrice: number;
  lineTotal: number;
};

export type CartQuoteDocument = {
  quoteNumber: string;
  locale: "es" | "en";
  issuedAt: Date;
  validUntil: Date;
  tier: StorefrontPriceTier;
  customerName: string | null;
  customerEmail: string | null;
  lines: CartQuoteLine[];
  subtotal: number;
  discount: number;
  /** null cuando el envío no se puede calcular (p. ej. compañía sobre el tope). */
  shipping: number | null;
  shippingFree: boolean;
  taxRate: number;
  tax: number;
  total: number;
};

function roundUsd(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Etiqueta corta de la configuración elegida (variante) para la línea del PDF. */
function variantLabelFor(
  optionValues: Record<string, string>,
  locale: "es" | "en",
): string | null {
  const orderedKeys = [
    ...STOREFRONT_VARIANT_OPTION_KEYS.filter((k) => k in optionValues),
    ...Object.keys(optionValues).filter(
      (k) =>
        !(STOREFRONT_VARIANT_OPTION_KEYS as readonly string[]).includes(k),
    ),
  ];
  const parts: string[] = [];
  for (const key of orderedKeys) {
    const raw = String(optionValues[key] ?? "").trim();
    if (!raw) continue;
    if (
      key === "hardDrive" &&
      raw.toLowerCase() === "no hard drive" &&
      locale === "es"
    ) {
      parts.push("Sin disco duro");
    } else {
      parts.push(raw);
    }
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function newQuoteNumber(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";
  const suffix = String(randomInt(0, 100000)).padStart(5, "0");
  return `COT-${get("year")}${get("month")}${get("day")}-${suffix}`;
}

export async function buildCartQuote(input: {
  items: CartQuoteItemInput[];
  locale?: string | null;
}): Promise<CartQuoteDocument> {
  const locale: "es" | "en" = input.locale === "en" ? "en" : "es";
  const items = (input.items ?? []).filter(
    (item) => item && typeof item.productId === "string" && item.qty > 0,
  );
  if (items.length === 0) {
    throw new CartQuoteError("El carrito está vacío.");
  }
  if (items.length > 100) {
    throw new CartQuoteError("Demasiadas líneas en el carrito.");
  }

  const user = await getCurrentUserService();
  const tier = resolveStorefrontPriceTier(user?.role);

  const productIds = [...new Set(items.map((item) => item.productId))];
  const [products, offer] = await Promise.all([
    getStorefrontProductsByIds(productIds),
    getPublicSiteOffer(),
  ]);
  const productsById = Object.fromEntries(products.map((p) => [p.id, p]));

  const lines: CartQuoteLine[] = [];
  const shippingLines: ShippingQuoteLineInput[] = [];
  let shippingBasisSubtotal = 0;

  for (const item of items) {
    const product = productsById[item.productId];
    if (!product) {
      throw new CartQuoteError(
        "Un producto del carrito ya no está disponible. Actualiza el carrito e inténtalo de nuevo.",
      );
    }
    const qty = Math.max(1, Math.min(999, Math.floor(item.qty) || 1));
    const variant = findStorefrontVariantBySku(
      product.variants,
      item.variantSku,
    );
    if (item.variantSku && !variant) {
      throw new CartQuoteError(
        "La configuración de un producto del carrito ya no está disponible. Actualiza el carrito e inténtalo de nuevo.",
      );
    }
    const unitPrice = cartLineUnitPrice(product, tier, item.variantSku);
    const lineTotal = roundUsd(unitPrice * qty);
    lines.push({
      name: storefrontProductDisplayName(product, locale),
      sku: variant?.sku ?? product.sku,
      variantLabel: variant
        ? variantLabelFor(variant.option_values, locale)
        : null,
      qty,
      unitPrice: roundUsd(unitPrice),
      lineTotal,
    });

    // El motor de envío recibe el subtotal a precio de producto, exactamente
    // igual que la ruta /api/shop/shipping/quote que alimenta el resumen.
    const shippingUnit = resolveStorefrontUnitPrice(product, tier);
    shippingBasisSubtotal += shippingUnit * qty;
    shippingLines.push({
      productId: product.id,
      quantity: qty,
      shippingType: product.shipping_type ?? "standard",
      shippingSurchargePerUnit: product.shipping_surcharge_per_unit ?? 0,
      brandSlug: product.brand_slug ?? null,
      sku: product.sku ?? null,
      productName: storefrontProductDisplayName(product, locale),
      unitPrice: shippingUnit,
    });
  }

  const subtotal = roundUsd(
    lines.reduce((sum, line) => sum + line.lineTotal, 0),
  );
  const { discountUsd, totalAfterDiscountUsd } = computeSiteOfferOnSubtotal(
    subtotal,
    offer,
  );

  const shippingQuote = await quoteShippingService({
    subtotal: roundUsd(shippingBasisSubtotal),
    lines: shippingLines,
    offer,
    locale,
    audience: tier,
  });
  const shipping =
    shippingQuote.status === "ok" ? roundUsd(shippingQuote.shippingTotal) : null;

  const taxBase = totalAfterDiscountUsd;
  const tax = roundUsd(taxBase * CART_QUOTE_TAX_RATE);
  const total = roundUsd(taxBase + (shipping ?? 0) + tax);

  const issuedAt = new Date();
  const validUntil = new Date(
    issuedAt.getTime() + CART_QUOTE_VALID_DAYS * 24 * 60 * 60 * 1000,
  );

  return {
    quoteNumber: newQuoteNumber(issuedAt),
    locale,
    issuedAt,
    validUntil,
    tier,
    customerName: user?.fullName?.trim() || null,
    customerEmail: user?.email ?? null,
    lines,
    subtotal,
    discount: roundUsd(discountUsd),
    shipping,
    shippingFree: Boolean(shippingQuote.freeShippingApplied),
    taxRate: CART_QUOTE_TAX_RATE,
    tax,
    total,
  };
}
