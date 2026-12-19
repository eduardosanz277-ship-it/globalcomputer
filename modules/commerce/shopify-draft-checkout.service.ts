/**
 * Pago de compañía por draft order de Shopify en tiempo real (vía a1 de
 * la investigación de la brecha web ↔ Shopify del 2026-12-15, en
 * HF/brecha_envio_shopify_compania_20261215.md).
 *
 * Problema que cierra: el «Pagar» actual crea un carrito anónimo de
 * Storefront API, y el checkout alojado cobra el PRECIO PÚBLICO de la
 * variante y el envío del perfil clásico de Shopify (gratis desde $149
 * para todo el mundo). La compañía aprobada debe pagar su precio exacto
 * y el envío del motor web (tramos de compañía, gratis desde $1,000).
 *
 * Solución: con sesión de compañía aprobada, el servidor crea un draft
 * order por la Admin API GraphQL con `priceOverride` por línea (precio de
 * compañía exacto, el mismo mecanismo probado en producción por el puente
 * de recogida) y `shippingLine` con el importe del motor web, y devuelve
 * el `invoiceUrl` como destino de pago. El pago sigue siendo el checkout
 * de Shopify, con la captura manual de la tienda.
 *
 * Interruptor: TODO esto vive detrás de
 * `isShopifyBusinessDraftCheckoutEnabled()` (flag
 * `SHOPIFY_BUSINESS_DRAFT_CHECKOUT` + `SHOPIFY_ADMIN_API_TOKEN`). Sin
 * ambas cosas, {@link resolveBusinessDraftCheckout} devuelve null y la
 * ruta sigue con el carrito de Storefront de siempre: el comportamiento
 * actual no cambia en absoluto. El cliente regular y el invitado nunca
 * entran aquí.
 *
 * Cálculo de importes: espejo EXACTO de `buildCartQuote`
 * (modules/commerce/cart-quote.service.ts), que es lo que la web muestra
 * a la compañía en su carrito y en su cotización PDF: precio unitario de
 * compañía por línea (`cartLineUnitPrice`), oferta del sitio como
 * descuento fijo del borrador (`appliedDiscount`, igual que el puente de
 * recogida) y envío de `quoteShippingService` con `audience: "business"`
 * sobre el subtotal a precio de producto.
 *
 * Impuestos: el borrador NO se marca `taxExempt` (a diferencia del de
 * recogida, cuya orden web nace con impuesto $0): Shopify calcula el
 * impuesto de Florida en el checkout de la factura cuando el cliente
 * introduce su dirección, igual que hoy en el checkout alojado. Por eso
 * tampoco se verifica el total del borrador al crearlo: sin dirección de
 * envío todavía no es el total final.
 *
 * Fallos: si la compañía SÍ es elegible y la creación del borrador
 * falla, se lanza `CheckoutSessionError` y NO se cae en silencio al
 * carrito de Storefront, porque ese carrito le cobraría el precio
 * público: exactamente la brecha que esta vía cierra.
 */

import { cartLineUnitPrice } from "@/components/store/cart-line-price";
import { computeSiteOfferOnSubtotal } from "@/lib/site-offer-discount";
import { getPublicSiteOffer } from "@/lib/site-offer.server";
import type { GcCartItem } from "@/lib/store-cart";
import { adminFetch, ShopifyAdminError } from "@/lib/shopify/admin-client";
import {
  isShopifyBusinessDraftCheckoutEnabled,
  ShopifyConfigError,
} from "@/lib/shopify/config";
import { resolveShopifyVariantBySkuLive } from "@/lib/shopify/resolve-variant";
import {
  resolveStorefrontUnitPrice,
  type StorefrontPriceTier,
} from "@/lib/storefront-pricing";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import {
  storefrontProductDisplayName,
} from "@/modules/catalog/storefront-product.shared";
import { getStorefrontProductsByIds } from "@/modules/catalog/storefront-products.service";
import { CheckoutSessionError } from "@/modules/commerce/stripe-checkout.service";
import { quoteShippingService } from "@/modules/shipping/shipping.service";
import type { ShippingQuoteLineInput } from "@/modules/shipping/shipping.types";

const DRAFT_ORDER_CREATE = /* GraphQL */ `
  mutation DraftOrderCreate($input: DraftOrderInput!) {
    draftOrderCreate(input: $input) {
      draftOrder {
        id
        name
        invoiceUrl
        totalPriceSet {
          shopMoney {
            amount
            currencyCode
          }
        }
      }
      userErrors {
        field
        message
      }
    }
  }
`;

type DraftOrderCreateData = {
  draftOrderCreate: {
    draftOrder: {
      id: string;
      name: string;
      invoiceUrl: string | null;
      totalPriceSet: {
        shopMoney: { amount: string; currencyCode: string };
      } | null;
    } | null;
    userErrors: { field: string[] | null; message: string }[];
  };
};

type DraftLineItemInput = {
  variantId?: string;
  title?: string;
  sku?: string;
  quantity: number;
  priceOverride?: { amount: string; currencyCode: "USD" };
  originalUnitPriceWithCurrency?: { amount: string; currencyCode: "USD" };
};

function roundUsd(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function money(amount: number): { amount: string; currencyCode: "USD" } {
  return { amount: roundUsd(amount).toFixed(2), currencyCode: "USD" };
}

export type ClientDraftOrderResult = {
  invoiceUrl: string;
  draftOrderId: string;
  draftOrderName: string | null;
  subtotal: number;
  discountUsd: number;
  shippingTotal: number;
  total: number;
};

/**
 * Núcleo de creación del draft order de Shopify para UN comprador
 * concreto, a los precios de SU nivel (compañía o cliente final):
 * `priceOverride` por línea con el precio exacto del nivel y
 * `shippingLine` con el importe del motor web de su audiencia. Lo usan
 * el checkout de compañía aprobada (`resolveBusinessDraftCheckout`) y
 * la cuenta especial del personal al crear el enlace de pago de un
 * cliente (módulo `modules/staff`). El llamante decide los guardas; aquí
 * solo se crea el borrador.
 */
export async function createDraftOrderForBuyer(input: {
  buyerEmail: string;
  tier: StorefrontPriceTier;
  items: GcCartItem[];
  locale: "es" | "en";
  note: string;
  tags: string[];
}): Promise<ClientDraftOrderResult> {
  const { items, locale, tier } = input;

  if (!items.length) {
    throw new CheckoutSessionError("El carrito está vacío.");
  }
  if (items.length > 100) {
    throw new CheckoutSessionError("Demasiadas líneas en el pedido.");
  }

  const ids = [...new Set(items.map((i) => i.productId))];
  const [products, offer] = await Promise.all([
    getStorefrontProductsByIds(ids),
    getPublicSiteOffer(),
  ]);
  const byId = Object.fromEntries(products.map((p) => [p.id, p]));

  type PreparedLine = {
    sku: string;
    name: string;
    qty: number;
    unitUsd: number;
  };
  const prepared: PreparedLine[] = [];
  const shippingLines: ShippingQuoteLineInput[] = [];
  let shippingBasisSubtotal = 0;

  for (const line of items) {
    const product = byId[line.productId];
    if (!product) {
      throw new CheckoutSessionError(
        "Un producto del carrito ya no está disponible. Actualiza el carrito e inténtalo de nuevo.",
      );
    }
    if (line.qty < 1 || line.qty > 999) {
      throw new CheckoutSessionError("Cantidad no válida en una línea del pedido.");
    }

    const unitUsd = roundUsd(cartLineUnitPrice(product, tier, line.variantSku));
    if (unitUsd < 0.01) {
      throw new CheckoutSessionError(
        `El producto «${product.name}» no tiene un importe válido para cobrar.`,
      );
    }
    prepared.push({
      sku: line.variantSku ?? product.sku,
      name: storefrontProductDisplayName(product, locale),
      qty: line.qty,
      unitUsd,
    });

    // El motor de envío recibe el subtotal a precio de producto, igual
    // que en buildCartQuote y en la ruta /api/shop/shipping/quote.
    const shippingUnit = resolveStorefrontUnitPrice(product, tier);
    shippingBasisSubtotal += shippingUnit * line.qty;
    shippingLines.push({
      productId: product.id,
      quantity: line.qty,
      shippingType: product.shipping_type ?? "standard",
      shippingSurchargePerUnit: product.shipping_surcharge_per_unit ?? 0,
      brandSlug: product.brand_slug ?? null,
      sku: line.variantSku ?? product.sku ?? null,
      productName: storefrontProductDisplayName(product, locale),
      unitPrice: shippingUnit,
    });
  }

  const subtotal = roundUsd(
    prepared.reduce((sum, line) => sum + line.unitUsd * line.qty, 0),
  );
  const { discountUsd } = computeSiteOfferOnSubtotal(subtotal, offer);

  const shippingQuote = await quoteShippingService({
    subtotal: roundUsd(shippingBasisSubtotal),
    lines: shippingLines,
    offer,
    locale,
    audience: tier,
  });

  if (shippingQuote.requiresQuote) {
    throw new CheckoutSessionError(
      "Este pedido supera el límite de cálculo automático de envío. Solicita una cotización por WhatsApp.",
    );
  }
  if (shippingQuote.status !== "ok") {
    throw new CheckoutSessionError(
      "No hay una tarifa de envío disponible para este subtotal. Revisa la configuración de envíos.",
    );
  }
  const shippingTotal = roundUsd(shippingQuote.shippingTotal);

  // Líneas del borrador: variante de Shopify con priceOverride al precio
  // exacto de compañía; si un SKU no resuelve variante, línea libre con
  // el mismo precio (el mismo recurso que usa el puente de recogida).
  const lineItems: DraftLineItemInput[] = [];
  for (const line of prepared) {
    const mapping = await resolveShopifyVariantBySkuLive(line.sku);
    if (mapping) {
      lineItems.push({
        variantId: mapping.variant_gid,
        quantity: line.qty,
        priceOverride: money(line.unitUsd),
      });
    } else {
      lineItems.push({
        title: line.name,
        sku: line.sku,
        quantity: line.qty,
        originalUnitPriceWithCurrency: money(line.unitUsd),
      });
    }
  }

  const draftInput: Record<string, unknown> = {
    email: input.buyerEmail,
    note: input.note,
    tags: input.tags,
    lineItems,
    shippingLine: {
      title:
        shippingTotal <= 0
          ? locale === "en"
            ? "Free shipping"
            : "Envío gratis"
          : locale === "en"
            ? "Shipping"
            : "Envío",
      priceWithCurrency: money(shippingTotal),
    },
  };
  if (discountUsd > 0) {
    draftInput.appliedDiscount = {
      title: locale === "en" ? "Website offer" : "Oferta del sitio",
      value: roundUsd(discountUsd),
      valueType: "FIXED_AMOUNT",
    };
  }

  let data: DraftOrderCreateData;
  try {
    data = await adminFetch<DraftOrderCreateData>(DRAFT_ORDER_CREATE, {
      input: draftInput,
    });
  } catch (e) {
    if (e instanceof ShopifyConfigError) {
      throw new CheckoutSessionError(e.message, 503);
    }
    if (e instanceof ShopifyAdminError) {
      throw new CheckoutSessionError(e.message, e.statusCode);
    }
    throw e;
  }

  const result = data.draftOrderCreate;
  if (result.userErrors.length > 0) {
    console.error(
      "[checkout/session] draftOrderCreate userErrors",
      result.userErrors,
    );
    throw new CheckoutSessionError(
      "No se pudo preparar el pago. Inténtalo de nuevo.",
      502,
    );
  }

  const invoiceUrl = result.draftOrder?.invoiceUrl;
  if (!result.draftOrder || !invoiceUrl) {
    throw new CheckoutSessionError(
      "No se pudo obtener la URL de pago. Inténtalo de nuevo.",
      500,
    );
  }

  return {
    invoiceUrl,
    draftOrderId: result.draftOrder.id,
    draftOrderName: result.draftOrder.name,
    subtotal,
    discountUsd: roundUsd(discountUsd),
    shippingTotal,
    total: roundUsd(subtotal - discountUsd + shippingTotal),
  };
}

/**
 * Si el comprador es una compañía aprobada y el interruptor está activo,
 * crea el draft order de pago y devuelve `{ url: invoiceUrl }`.
 * Devuelve null cuando la vía no aplica (interruptor apagado o comprador
 * que no es compañía aprobada) para que la ruta siga su flujo normal.
 */
export async function resolveBusinessDraftCheckout(
  items: GcCartItem[],
  locale: "es" | "en" = "es",
): Promise<{ url: string } | null> {
  if (!isShopifyBusinessDraftCheckoutEnabled()) {
    return null;
  }

  const user = await getCurrentUserService();
  if (
    !user ||
    user.role !== "BUSINESS" ||
    user.businessRegistrationStatus !== "approved"
  ) {
    return null;
  }

  const draft = await createDraftOrderForBuyer({
    buyerEmail: user.email,
    tier: "business",
    items,
    locale,
    note:
      locale === "en"
        ? "Web payment — business account"
        : "Pago web — cuenta de compañía",
    tags: ["pago-web-compania"],
  });

  console.info("[checkout/session] draft order de compañía creado", {
    draftOrderId: draft.draftOrderId,
    draftOrderName: draft.draftOrderName,
    subtotal: draft.subtotal,
    discountUsd: draft.discountUsd,
    shippingTotal: draft.shippingTotal,
  });

  return { url: draft.invoiceUrl };
}
