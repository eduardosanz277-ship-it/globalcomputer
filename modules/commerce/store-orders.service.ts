import Stripe from "stripe";
import {
  localePatchForExistingOrder,
  PLACEHOLDER_CUSTOMER_EMAIL,
  recognizedEmailLocale,
  resolveCheckoutOrderLocale,
  stripeSessionCustomerEmail,
  stripeSessionCustomerName,
} from "@/lib/email/order-confirmation-locale";
import { parseAppLocale } from "@/lib/i18n/parse-locale";
import type { Locale } from "@/components/i18n/translations";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { computeSiteOfferOnSubtotal } from "@/lib/site-offer-discount";
import { getPublicSiteOffer } from "@/lib/site-offer.server";
import {
  resolveStorefrontPriceTier,
  resolveStorefrontUnitPrice,
} from "@/lib/storefront-pricing";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import type { SessionUser } from "@/modules/auth/auth.types";
import { storefrontProductDisplayName } from "@/modules/catalog/storefront-product.shared";
import { getStorefrontProductsByIds } from "@/modules/catalog/storefront-products.service";
import {
  buildWhatsAppQuoteMessage,
  buildWhatsAppUrl,
  shouldRedirectToWhatsApp,
} from "@/modules/shipping/shipping.calculator";
import {
  getShippingSettingsService,
  quoteShippingService,
} from "@/modules/shipping/shipping.service";
import type { ShippingQuoteLineInput } from "@/modules/shipping/shipping.types";
import { maybeSendStoreOrderConfirmationEmail } from "@/modules/commerce/store-order-confirmation-email.service";
import { maybeSendManualQuoteRequestEmail } from "@/modules/commerce/store-manual-quote-email.service";
import { maybeSendPickupOrderEmails } from "@/modules/commerce/store-pickup-order-email.service";
import {
  isPickupOrderHistory,
  PICKUP_ORDER_HISTORY_NOTE,
} from "@/lib/store-order-pickup";
import { processOrderInventory } from "@/modules/commerce/inventory.service";
import { recordStoreOrderStatusChange } from "@/modules/commerce/store-order-status-history";
import { shippingAddressFromStripeSession } from "@/lib/order-shipping-lines";
import {
  canStripePromoteToConfirmed,
  resolveStatusAfterStripePayment,
} from "@/modules/commerce/store-order-status-rules";

export type SiteOrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipping"
  | "completed"
  | "cancelled";

export type StoreOrderShippingMethod = "automatic" | "manual";

export type SiteOrderItemInput = {
  productId: string;
  qty: number;
};

export type CreateSiteOrderInput = {
  name?: string;
  email?: string;
  items: SiteOrderItemInput[];
  stripeSessionId?: string;
  locale?: string | null;
};

export type SiteOrderRow = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_email: string;
  status: SiteOrderStatus;
  total_amount: string;
  created_at: string;
  amount_subtotal: string;
  amount_tax: string;
  amount_shipping: string;
  amount_discount: string;
  amount_shipping_base: string;
  amount_shipping_surcharge: string;
  shipping_method: StoreOrderShippingMethod;
  stripe_amount_total: string;
  stripe_payment_status: string | null;
  stripe_payment_intent: string | null;
};

export class SiteOrderError extends Error {
  constructor(message: string, public statusCode: number = 400) {
    super(message);
    this.name = "SiteOrderError";
  }
}

const MINIMUM_ITEM_COUNT = 1;

const SITE_ORDER_SELECT =
  "id, order_number, customer_name, customer_email, status, locale, total_amount, created_at, amount_subtotal, amount_tax, amount_shipping, amount_discount, amount_shipping_base, amount_shipping_surcharge, shipping_method, stripe_amount_total, stripe_payment_status, stripe_payment_intent";

type OrderPricingBreakdown = {
  amount_discount: number;
  amount_shipping_base: number;
  amount_shipping_surcharge: number;
  shipping_method: StoreOrderShippingMethod;
};

function getStripeServer(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new SiteOrderError("Pago no configurado (falta STRIPE_SECRET_KEY).", 503);
  }
  return new Stripe(key, { apiVersion: "2026-03-25.dahlia" });
}

async function maybeSendPaidStripeOrderConfirmation(input: {
  orderId: string;
  session: Stripe.Checkout.Session | null;
  supabase: ReturnType<typeof createSupabaseAdminClient>;
}): Promise<void> {
  if (!input.session || input.session.payment_status !== "paid") {
    console.info("[ORDER_CONFIRMATION_EMAIL]", {
      orderId: input.orderId,
      status: "skipped_unpaid_or_no_session",
      paymentStatus: input.session?.payment_status ?? null,
    });
    return;
  }

  // Process inventory from the createSiteOrder path (called when user reaches
  // /cart/success). This is server-side and verifies payment via Stripe API.
  // The RPC is idempotent: if the webhook already processed inventory it returns
  // 'already_processed' immediately without touching any row.
  try {
    const inventoryResult = await processOrderInventory(
      input.orderId,
      input.supabase,
    );

    if (inventoryResult.status === "conflict") {
      // Pago cobrado, pero no hay stock: el pedido queda pending para revisión.
      console.warn("[INVENTORY] conflict en ruta createSiteOrder - pedido requiere atención", {
        orderId: input.orderId,
        conflicts: inventoryResult.conflicts,
      });
      return;
    }

    if (inventoryResult.status === "error") {
      // Transient error (e.g. DB temporarily unavailable or RPC not deployed yet).
      // Do NOT throw here – the webhook handler is responsible for retries via
      // Stripe's retry mechanism. Log and exit without sending email.
      console.error("[INVENTORY] error en ruta createSiteOrder - email diferido al webhook", {
        orderId: input.orderId,
        error: inventoryResult.error,
      });
      return;
    }

    // status === 'success' | 'already_processed': inventory is confirmed.
  } catch (err) {
    console.error("[INVENTORY] error inesperado en ruta createSiteOrder", {
      orderId: input.orderId,
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  const { data: afterInventory } = await input.supabase
    .from("store_orders")
    .select("status")
    .eq("id", input.orderId)
    .maybeSingle();
  await promotePendingOrderToConfirmed({
    supabase: input.supabase,
    orderId: input.orderId,
    previousStatus: (afterInventory?.status as SiteOrderStatus | undefined) ?? null,
    note: "stripe_checkout",
  });

  try {
    await maybeSendStoreOrderConfirmationEmail({
      orderId: input.orderId,
      session: input.session,
      supabase: input.supabase,
    });
  } catch (err) {
    console.error("[ORDER_CONFIRMATION_EMAIL] envío tras checkout falló", {
      orderId: input.orderId,
      error: err instanceof Error ? err.message : "unknown",
    });
  }
}

async function promotePendingOrderToConfirmed(input: {
  supabase: ReturnType<typeof createSupabaseAdminClient>;
  orderId: string;
  previousStatus: SiteOrderStatus | null;
  note: string;
}): Promise<boolean> {
  if (!canStripePromoteToConfirmed(input.previousStatus)) {
    return false;
  }

  const { data: current } = await input.supabase
    .from("store_orders")
    .select("id, inventory_status")
    .eq("id", input.orderId)
    .maybeSingle();
  if (current?.inventory_status === "conflict") {
    return false;
  }

  const { data: promoted, error } = await input.supabase
    .from("store_orders")
    .update({ status: "confirmed" })
    .eq("id", input.orderId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (error) {
    console.warn("[store-orders] no se pudo confirmar pedido Stripe", error);
    return false;
  }
  if (!promoted?.id) return false;

  // El pending interno de Stripe no forma parte del historial visible:
  // un pago con stock empieza en Confirmado.
  const { error: historyCleanupError } = await input.supabase
    .from("store_order_status_history")
    .delete()
    .eq("store_order_id", input.orderId)
    .eq("status", "pending");
  if (historyCleanupError) {
    console.warn(
      "[store-orders] no se pudo limpiar pending del historial Stripe",
      historyCleanupError,
    );
  }

  await recordStoreOrderStatusChange({
    orderId: input.orderId,
    status: "confirmed",
    previousStatus: null,
    note: input.note,
    supabase: input.supabase,
  });
  return true;
}

async function persistStripeCheckoutConfirmedStatus(input: {
  supabase: ReturnType<typeof createSupabaseAdminClient>;
  orderId: string;
  currentStatus: string | null | undefined;
  extra?: Record<string, unknown>;
}): Promise<SiteOrderStatus> {
  const previousStatus =
    (input.currentStatus as SiteOrderStatus | undefined) ?? null;
  const resolved = resolveStatusAfterStripePayment(
    previousStatus,
  ) as SiteOrderStatus;

  const extra = input.extra ?? {};
  if (Object.keys(extra).length > 0) {
    const { error } = await input.supabase
      .from("store_orders")
      .update(extra)
      .eq("id", input.orderId);
    if (error) {
      console.warn("[store-orders] no se pudo alinear locale Stripe", error);
    }
  }

  if (!canStripePromoteToConfirmed(previousStatus)) {
    return resolved;
  }

  const promoted = await promotePendingOrderToConfirmed({
    supabase: input.supabase,
    orderId: input.orderId,
    previousStatus,
    note: "stripe_checkout",
  });
  return promoted ? "confirmed" : resolved;
}

/** Locale de la compra: metadata de Checkout > body. Nunca session.locale ni default `es`. */
async function resolveLocaleForStripeCheckout(
  stripeSessionId: string | null | undefined,
  fallbackLocale?: string | null,
): Promise<{ locale: Locale; session: Stripe.Checkout.Session | null }> {
  const sid = stripeSessionId?.trim();
  if (!sid) {
    return { locale: resolveCheckoutOrderLocale(null, fallbackLocale), session: null };
  }
  try {
    const session = await getStripeServer().checkout.sessions.retrieve(sid);
    const locale = resolveCheckoutOrderLocale(
      session.metadata?.locale ?? session.metadata?.app_locale,
      fallbackLocale,
    );
    console.info("[store-orders] locale Checkout", {
      metadataLocale: session.metadata?.locale ?? null,
      appLocale: session.metadata?.app_locale ?? null,
      payloadLocale: fallbackLocale ?? null,
      resolved: locale,
    });
    return { locale, session };
  } catch (err) {
    console.warn("[store-orders] no se pudo leer locale de Stripe", err);
    return {
      locale: resolveCheckoutOrderLocale(null, fallbackLocale),
      session: null,
    };
  }
}

async function saveStoreOrderShippingFromStripe(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  orderId: string,
  session: Stripe.Checkout.Session | null | undefined,
): Promise<void> {
  if (!session) return;
  const address = shippingAddressFromStripeSession(session);
  if (!address) return;
  const { error } = await supabase.from("store_order_shipping_addresses").insert({
    store_order_id: orderId,
    ...address,
  });
  if (error && error.code !== "23505") {
    console.warn(
      "[store-orders] no se pudo guardar dirección de envío Stripe",
      error.message,
    );
  }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function parseMoneyMeta(raw: string | undefined | null): number {
  if (raw == null || raw === "") return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Number(n.toFixed(2));
}

function breakdownFromStripeMetadata(
  meta: Stripe.Metadata | null | undefined,
): OrderPricingBreakdown {
  return {
    amount_discount: parseMoneyMeta(meta?.amount_discount),
    amount_shipping_base: parseMoneyMeta(meta?.shipping_base),
    amount_shipping_surcharge: parseMoneyMeta(meta?.shipping_surcharges),
    shipping_method:
      meta?.shipping_method === "manual" ? "manual" : "automatic",
  };
}

function mapSiteOrderRow(row: {
  id: string;
  order_number?: string | null;
  customer_name: string;
  customer_email: string;
  status: string;
  total_amount: string | number;
  created_at: string;
  amount_subtotal: string | number;
  amount_tax: string | number;
  amount_shipping: string | number;
  amount_discount?: string | number | null;
  amount_shipping_base?: string | number | null;
  amount_shipping_surcharge?: string | number | null;
  shipping_method?: string | null;
  stripe_amount_total: string | number;
  stripe_payment_status: string | null;
  stripe_payment_intent: string | null;
}): SiteOrderRow {
  return {
    id: row.id,
    order_number: String(row.order_number ?? "").trim() || row.id,
    customer_name: row.customer_name,
    customer_email: row.customer_email,
    status: row.status as SiteOrderStatus,
    total_amount: String(row.total_amount),
    created_at: row.created_at,
    amount_subtotal: String(row.amount_subtotal),
    amount_tax: String(row.amount_tax),
    amount_shipping: String(row.amount_shipping),
    amount_discount: String(row.amount_discount ?? 0),
    amount_shipping_base: String(row.amount_shipping_base ?? 0),
    amount_shipping_surcharge: String(row.amount_shipping_surcharge ?? 0),
    shipping_method:
      row.shipping_method === "manual" ? "manual" : "automatic",
    stripe_amount_total: String(row.stripe_amount_total),
    stripe_payment_status: row.stripe_payment_status,
    stripe_payment_intent: row.stripe_payment_intent,
  };
}

async function resolveOrderPricingBreakdown(input: {
  subtotal: number;
  lines: ShippingQuoteLineInput[];
  stripeSessionId?: string;
}): Promise<OrderPricingBreakdown> {
  if (input.stripeSessionId?.trim()) {
    try {
      const stripe = getStripeServer();
      const session = await stripe.checkout.sessions.retrieve(
        input.stripeSessionId.trim(),
      );
      if (session.metadata) {
        return breakdownFromStripeMetadata(session.metadata);
      }
    } catch {
      /* fallback local */
    }
  }

  const offer = await getPublicSiteOffer();
  const { discountUsd } = computeSiteOfferOnSubtotal(input.subtotal, offer);
  const quote = await quoteShippingService({
    subtotal: input.subtotal,
    lines: input.lines,
  });

  if (quote.requiresQuote) {
    return {
      amount_discount: discountUsd,
      amount_shipping_base: 0,
      amount_shipping_surcharge: 0,
      shipping_method: "manual",
    };
  }

  return {
    amount_discount: discountUsd,
    amount_shipping_base: quote.baseRate,
    amount_shipping_surcharge: quote.surchargesTotal,
    shipping_method: "automatic",
  };
}

export async function getStoreOrderNumberByStripeSessionId(
  sessionId: string,
): Promise<string | null> {
  const id = sessionId.trim();
  if (!id) return null;

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("store_orders")
    .select("id, order_number")
    .eq("stripe_session_id", id)
    .maybeSingle();

  if (error) {
    console.error("[store-orders] get by stripe session", error.message);
    return null;
  }
  if (!data) return null;
  const orderNumber = String(data.order_number ?? "").trim();
  return orderNumber || String(data.id);
}

export async function createSiteOrder(
  payload: CreateSiteOrderInput,
): Promise<SiteOrderRow> {
  const user = await getCurrentUserService();
  const supabase = createSupabaseAdminClient();

  if (payload.stripeSessionId?.trim()) {
    const { data: existing } = await supabase
      .from("store_orders")
      .select(SITE_ORDER_SELECT)
      .eq("stripe_session_id", payload.stripeSessionId.trim())
      .maybeSingle();
    if (existing) {
      const { locale, session } = await resolveLocaleForStripeCheckout(
        payload.stripeSessionId,
        payload.locale,
      );
      const extra: Record<string, unknown> = {};
      const localePatch = localePatchForExistingOrder(
        (existing as { locale?: string | null }).locale,
        locale,
      );
      if (localePatch) extra.locale = localePatch;

      const stripeEmail = stripeSessionCustomerEmail(session);
      const existingEmail = String(existing.customer_email ?? "")
        .trim()
        .toLowerCase();
      if (stripeEmail && stripeEmail !== existingEmail) {
        extra.customer_email = stripeEmail;
      }
      const stripeName = stripeSessionCustomerName(session);
      if (stripeName && (!existing.customer_name || existing.customer_name === "Cliente")) {
        extra.customer_name = stripeName;
      }
      Object.assign(extra, moneyPatchFromCheckoutSession(session));

      const nextStatus = await persistStripeCheckoutConfirmedStatus({
        supabase,
        orderId: existing.id,
        currentStatus: existing.status,
        extra: Object.keys(extra).length > 0 ? extra : undefined,
      });
      await saveStoreOrderShippingFromStripe(supabase, existing.id, session);
      try {
        await maybeSendPaidStripeOrderConfirmation({
          orderId: existing.id,
          session,
          supabase,
        });
      } catch (err) {
        console.error("[store-orders] post-sync confirmación falló", {
          orderId: existing.id,
          error: err instanceof Error ? err.message : "unknown",
        });
      }
      return mapSiteOrderRow({
        ...existing,
        ...moneyPatchFromCheckoutSession(session),
        status: nextStatus,
      });
    }
  }

  if (payload.items.length < MINIMUM_ITEM_COUNT) {
    throw new SiteOrderError("El carrito debe tener al menos un producto.");
  }

  const tier = resolveStorefrontPriceTier(user?.role);

  const productIds = [...new Set(payload.items.map((item) => item.productId))];
  const products = await getStorefrontProductsByIds(productIds);
  const productsById = Object.fromEntries(products.map((p) => [p.id, p]));

  let totalAmount = 0;
  const shippingLines: ShippingQuoteLineInput[] = [];
  const normalizedItems = payload.items.map((item) => {
    const product = productsById[item.productId];
    if (!product) {
      throw new SiteOrderError(`El producto ${item.productId} ya no existe.`, 400);
    }
    if (item.qty < 1) {
      throw new SiteOrderError("La cantidad debe ser al menos 1.", 400);
    }

    const unitPrice = resolveStorefrontUnitPrice(product, tier);
    const linePrice = unitPrice * item.qty;
    totalAmount += linePrice;
    shippingLines.push({
      productId: product.id,
      quantity: item.qty,
      shippingType: product.shipping_type ?? "standard",
      shippingSurchargePerUnit: product.shipping_surcharge_per_unit ?? 0,
      brandSlug: product.brand_slug ?? null,
      sku: product.sku ?? null,
      unitPrice,
    });

    return {
      product,
      qty: item.qty,
      unitPrice,
      totalPrice: Number(linePrice.toFixed(2)),
    };
  });

  const pricing = await resolveOrderPricingBreakdown({
    subtotal: totalAmount,
    lines: shippingLines,
    stripeSessionId: payload.stripeSessionId,
  });
  const shippingTotal =
    pricing.shipping_method === "manual"
      ? 0
      : Number(
          (
            pricing.amount_shipping_base + pricing.amount_shipping_surcharge
          ).toFixed(2),
        );
  const finalTotal = Number(
    (totalAmount - pricing.amount_discount + shippingTotal).toFixed(2),
  );

  const { locale, session } = await resolveLocaleForStripeCheckout(
    payload.stripeSessionId,
    payload.locale,
  );
  const stripeEmail = stripeSessionCustomerEmail(session);
  const stripeName = stripeSessionCustomerName(session);
  const customerName =
    stripeName ||
    payload.name?.trim() ||
    user?.fullName?.trim() ||
    "Cliente";
  const customerEmail =
    stripeEmail ||
    payload.email?.trim().toLowerCase() ||
    user?.email?.trim().toLowerCase() ||
    PLACEHOLDER_CUSTOMER_EMAIL;

  const stripeMoney = session ? moneyFromCheckoutSession(session) : null;

  const { data: order, error: orderError } = await supabase
    .from("store_orders")
    .insert({
      user_id: user?.id ?? null,
      customer_name: customerName,
      customer_email: customerEmail,
      stripe_session_id: payload.stripeSessionId ?? null,
      status: "pending",
      locale,
      total_amount: stripeMoney?.amount_total ?? finalTotal,
      amount_subtotal:
        stripeMoney?.amount_subtotal ?? Number(totalAmount.toFixed(2)),
      amount_tax: stripeMoney?.amount_tax ?? 0,
      amount_shipping: stripeMoney?.amount_shipping ?? shippingTotal,
      amount_discount: pricing.amount_discount,
      amount_shipping_base: pricing.amount_shipping_base,
      amount_shipping_surcharge: pricing.amount_shipping_surcharge,
      shipping_method: pricing.shipping_method,
      stripe_amount_total: stripeMoney?.amount_total ?? finalTotal,
      stripe_payment_status:
        stripeMoney?.stripe_payment_status ?? session?.payment_status ?? null,
      stripe_payment_intent: stripeMoney?.stripe_payment_intent ?? null,
    })
    .select(SITE_ORDER_SELECT)
    .maybeSingle();

  if (orderError?.code === "23505" && payload.stripeSessionId?.trim()) {
    const { data: dup } = await supabase
      .from("store_orders")
      .select(SITE_ORDER_SELECT)
      .eq("stripe_session_id", payload.stripeSessionId.trim())
      .maybeSingle();
    if (dup) {
      const { locale, session } = await resolveLocaleForStripeCheckout(
        payload.stripeSessionId,
        payload.locale,
      );
      const extra: Record<string, unknown> = {};
      const localePatch = localePatchForExistingOrder(
        (dup as { locale?: string | null }).locale,
        locale,
      );
      if (localePatch) extra.locale = localePatch;
      const stripeEmail = stripeSessionCustomerEmail(session);
      const existingEmail = String(dup.customer_email ?? "").trim().toLowerCase();
      if (stripeEmail && stripeEmail !== existingEmail) {
        extra.customer_email = stripeEmail;
      }
      Object.assign(extra, moneyPatchFromCheckoutSession(session));
      const nextStatus = await persistStripeCheckoutConfirmedStatus({
        supabase,
        orderId: dup.id,
        currentStatus: dup.status,
        extra: Object.keys(extra).length > 0 ? extra : undefined,
      });
      await saveStoreOrderShippingFromStripe(supabase, dup.id, session);
      try {
        await maybeSendPaidStripeOrderConfirmation({
          orderId: dup.id,
          session,
          supabase,
        });
      } catch (err) {
        console.error("[store-orders] post-sync confirmación falló", {
          orderId: dup.id,
          error: err instanceof Error ? err.message : "unknown",
        });
      }
      return mapSiteOrderRow({
        ...dup,
        ...moneyPatchFromCheckoutSession(session),
        status: nextStatus,
      });
    }
  }

  if (orderError || !order) {
    throw new SiteOrderError("No se pudo registrar el pedido.", 500);
  }

  const orderItems = normalizedItems.map((line) => ({
    store_order_id: order.id,
    product_id: line.product.id,
    product_name: line.product.name,
    product_sku: line.product.sku?.trim() || null,
    quantity: line.qty,
    unit_price: Number(line.unitPrice.toFixed(2)),
    total_price: Number(line.totalPrice.toFixed(2)),
  }));

  const { error: itemsError } = await supabase
    .from("store_order_items")
    .insert(orderItems);
  if (itemsError) {
    throw new SiteOrderError("No se pudieron guardar las líneas del pedido.", 500);
  }

  await saveStoreOrderShippingFromStripe(supabase, order.id, session);
  try {
    await maybeSendPaidStripeOrderConfirmation({
      orderId: order.id,
      session,
      supabase,
    });
  } catch (err) {
    console.error("[store-orders] post-create confirmación falló", {
      orderId: order.id,
      error: err instanceof Error ? err.message : "unknown",
    });
  }

  return mapSiteOrderRow(order);
}

export type CreateManualQuoteOrderInput = {
  items: SiteOrderItemInput[];
  locale?: string | null;
  name?: string;
  email?: string;
  shippingAddress: ManualQuoteShippingAddressInput;
};

export type ManualQuoteShippingAddressInput = {
  recipientName: string;
  recipientPhone: string;
  recipientEmail?: string | null;
  addressLine: string;
  addressLine2?: string | null;
  city: string;
  state?: string | null;
  postalCode: string;
  country: string;
};

export type CreateManualQuoteOrderResult = {
  order: SiteOrderRow;
  whatsappUrl: string;
};

/**
 * Pedido manual por cotización WhatsApp: status pending, sin envío en el total.
 */
export async function createManualQuoteOrder(
  payload: CreateManualQuoteOrderInput,
): Promise<CreateManualQuoteOrderResult> {
  if (payload.items.length < MINIMUM_ITEM_COUNT) {
    throw new SiteOrderError("El carrito debe tener al menos un producto.");
  }

  const shippingAddress = normalizeManualShippingAddress(payload.shippingAddress);
  if (!shippingAddress) {
    throw new SiteOrderError(
      "Completa la dirección de envío para solicitar la cotización.",
      400,
    );
  }

  const user = await getCurrentUserService();
  const tier = resolveStorefrontPriceTier(user?.role);
  const locale = parseAppLocale(payload.locale);

  const productIds = [...new Set(payload.items.map((item) => item.productId))];
  const [products, offer, settings] = await Promise.all([
    getStorefrontProductsByIds(productIds),
    getPublicSiteOffer(),
    getShippingSettingsService(),
  ]);
  const productsById = Object.fromEntries(products.map((p) => [p.id, p]));

  let subtotal = 0;
  const shippingLines: ShippingQuoteLineInput[] = [];
  const normalizedItems: {
    product: (typeof products)[number];
    qty: number;
    unitPrice: number;
    totalPrice: number;
  }[] = [];

  for (const item of payload.items) {
    const product = productsById[item.productId];
    if (!product) {
      throw new SiteOrderError(`El producto ${item.productId} ya no existe.`, 400);
    }
    const qty = Math.max(0, Math.floor(item.qty));
    if (qty < 1) {
      throw new SiteOrderError("La cantidad debe ser al menos 1.", 400);
    }
    const unitPrice = resolveStorefrontUnitPrice(product, tier);
    const linePrice = unitPrice * qty;
    subtotal += linePrice;
    shippingLines.push({
      productId: product.id,
      quantity: qty,
      shippingType: product.shipping_type ?? "standard",
      shippingSurchargePerUnit: product.shipping_surcharge_per_unit ?? 0,
      brandSlug: product.brand_slug ?? null,
      sku: product.sku ?? null,
      productName: storefrontProductDisplayName(product, locale),
      unitPrice,
    });
    normalizedItems.push({
      product,
      qty,
      unitPrice,
      totalPrice: Number(linePrice.toFixed(2)),
    });
  }

  subtotal = Number(subtotal.toFixed(2));
  if (!shouldRedirectToWhatsApp(subtotal, settings.autoCalcMaxSubtotal)) {
    throw new SiteOrderError(
      "Este pedido no requiere cotización manual de envío.",
      400,
    );
  }

  const { discountUsd, totalAfterDiscountUsd } = computeSiteOfferOnSubtotal(
    subtotal,
    offer,
  );
  const merchandiseTotal = Number(totalAfterDiscountUsd.toFixed(2));

  const customerName =
    payload.name?.trim() ||
    shippingAddress.recipientName ||
    user?.fullName?.trim() ||
    "Cliente";
  const customerEmail =
    payload.email?.trim() ||
    shippingAddress.recipientEmail?.trim() ||
    user?.email?.trim() ||
    "cliente@globalcomputer.com";

  const supabase = createSupabaseAdminClient();
  const { data: order, error: orderError } = await supabase
    .from("store_orders")
    .insert({
      user_id: user?.id ?? null,
      customer_name: customerName,
      customer_email: customerEmail,
      stripe_session_id: null,
      status: "pending",
      locale,
      total_amount: merchandiseTotal,
      amount_subtotal: subtotal,
      amount_tax: 0,
      amount_shipping: 0,
      amount_discount: discountUsd,
      amount_shipping_base: 0,
      amount_shipping_surcharge: 0,
      shipping_method: "manual",
      stripe_amount_total: 0,
      stripe_payment_status: null,
      stripe_payment_intent: null,
    })
    .select(SITE_ORDER_SELECT)
    .maybeSingle();

  if (orderError || !order) {
    console.error("[store-orders] create manual quote", orderError);
    throw new SiteOrderError("No se pudo registrar el pedido.", 500);
  }

  await recordStoreOrderStatusChange({
    orderId: order.id,
    status: "pending",
    previousStatus: null,
    note: "manual_quote",
    supabase,
  });

  const { error: itemsError } = await supabase.from("store_order_items").insert(
    normalizedItems.map((line) => ({
      store_order_id: order.id,
      product_id: line.product.id,
      product_name: storefrontProductDisplayName(line.product, locale),
      product_sku: line.product.sku?.trim() || null,
      quantity: line.qty,
      unit_price: Number(line.unitPrice.toFixed(2)),
      total_price: Number(line.totalPrice.toFixed(2)),
    })),
  );
  if (itemsError) {
    console.error("[store-orders] create manual quote items", itemsError);
    throw new SiteOrderError("No se pudieron guardar las líneas del pedido.", 500);
  }

  const { error: addressError } = await supabase
    .from("store_order_shipping_addresses")
    .insert({
      store_order_id: order.id,
      recipient_name: shippingAddress.recipientName,
      recipient_phone: shippingAddress.recipientPhone,
      recipient_email: shippingAddress.recipientEmail,
      address_line: shippingAddress.addressLine,
      address_line_2: shippingAddress.addressLine2,
      city: shippingAddress.city,
      state: shippingAddress.state,
      postal_code: shippingAddress.postalCode,
      country: shippingAddress.country,
    });
  if (addressError) {
    console.error("[store-orders] create manual quote address", addressError);
    throw new SiteOrderError(
      "No se pudo guardar la dirección de envío del pedido.",
      500,
    );
  }

  await maybeSendManualQuoteRequestEmail({
    orderId: order.id,
    locale,
    supabase,
  });

  const intro =
    locale === "en"
      ? settings.whatsappMessageEn.trim() || settings.whatsappMessage
      : settings.whatsappMessage;
  const baseMessage = buildWhatsAppQuoteMessage(
    intro,
    shippingLines,
    subtotal,
    offer,
    locale,
    order.order_number,
  );
  const addressLabel =
    locale === "en" ? "Shipping address" : "Dirección de envío";
  const addressLines = [
    shippingAddress.recipientName,
    shippingAddress.recipientPhone,
    shippingAddress.recipientEmail,
    shippingAddress.addressLine,
    shippingAddress.addressLine2,
    [shippingAddress.city, shippingAddress.state, shippingAddress.postalCode]
      .filter(Boolean)
      .join(", "),
    shippingAddress.country,
  ].filter((line) => Boolean(line?.trim()));
  const message = `${baseMessage}\n\n${addressLabel}:\n${addressLines.join("\n")}`;
  const whatsappUrl = buildWhatsAppUrl(settings.whatsappPhone, message);
  if (!whatsappUrl) {
    throw new SiteOrderError(
      "Configura el WhatsApp de envíos en el panel admin.",
      400,
    );
  }

  return {
    order: mapSiteOrderRow(order),
    whatsappUrl,
  };
}

function normalizeManualShippingAddress(
  raw: ManualQuoteShippingAddressInput | null | undefined,
): {
  recipientName: string;
  recipientPhone: string;
  recipientEmail: string | null;
  addressLine: string;
  addressLine2: string | null;
  city: string;
  state: string | null;
  postalCode: string;
  country: string;
} | null {
  if (!raw) return null;
  const recipientName = raw.recipientName?.trim() ?? "";
  const recipientPhone = raw.recipientPhone?.trim() ?? "";
  const addressLine = raw.addressLine?.trim() ?? "";
  const city = raw.city?.trim() ?? "";
  const postalCode = raw.postalCode?.trim() ?? "";
  const country = (raw.country?.trim() || "US").toUpperCase();
  if (
    !recipientName ||
    !recipientPhone ||
    !addressLine ||
    !city ||
    !postalCode ||
    !country
  ) {
    return null;
  }
  const recipientEmail = raw.recipientEmail?.trim() || null;
  const addressLine2 = raw.addressLine2?.trim() || null;
  const state = raw.state?.trim() || null;
  return {
    recipientName,
    recipientPhone,
    recipientEmail,
    addressLine,
    addressLine2,
    city,
    state,
    postalCode,
    country,
  };
}

export type CreatePickupOrderInput = {
  items: SiteOrderItemInput[];
  locale?: string | null;
  name?: string;
  email?: string;
};

/**
 * Orden «Recoger en tienda» (Miami, recogida local).
 *
 * Para el propio cliente: solo cuentas BUSINESS aprobadas — la orden nace
 * `pending` (pendiente de confirmación) con precios de compañía, sin pago,
 * sin envío y sin sesión de Stripe, así que NO entra al puente de ventas
 * pagadas (GoHighLevel) ni al flujo de Shopify. Jose la confirma desde el
 * panel admin; el pago se hace después, con el método que la compañía elija.
 *
 * Desde la cuenta especial del personal (`staffId` presente, sesión
 * actuando por el cliente): la puede crear para CUALQUIER cliente,
 * empresa o final, con los precios de ese cliente, y la fila de creación
 * del historial lleva `changed_by` = el empleado, que es la auditoría.
 * Una compañía aún no aprobada por Jose no recibe órdenes del personal
 * con precios de compañía.
 *
 * Representación: `shipping_method = 'manual'` + nota de historial
 * `pickup_order` (ver `lib/store-order-pickup.ts`).
 */
export async function createPickupOrder(
  payload: CreatePickupOrderInput,
): Promise<SiteOrderRow> {
  const user = await getCurrentUserService();
  if (!user) {
    throw new SiteOrderError(
      "La recogida en tienda solo está disponible para cuentas de compañía.",
      403,
    );
  }
  return createPickupOrderForUser({
    user,
    staffId: user.actingAs?.staffId ?? null,
    payload,
  });
}

export async function createPickupOrderForUser(input: {
  user: SessionUser;
  staffId?: string | null;
  payload: CreatePickupOrderInput;
}): Promise<SiteOrderRow> {
  const { user, payload } = input;
  const staffId = input.staffId ?? null;
  if (user.role !== "BUSINESS" && !staffId) {
    throw new SiteOrderError(
      "La recogida en tienda solo está disponible para cuentas de compañía.",
      403,
    );
  }
  if (
    staffId &&
    user.role === "BUSINESS" &&
    user.businessRegistrationStatus !== "approved"
  ) {
    throw new SiteOrderError(
      "Esta compañía aún no está aprobada: todavía no puede recibir órdenes con precios de compañía.",
      403,
    );
  }

  if (payload.items.length < MINIMUM_ITEM_COUNT) {
    throw new SiteOrderError("El carrito debe tener al menos un producto.");
  }

  const tier = resolveStorefrontPriceTier(user.role);
  const locale = parseAppLocale(payload.locale);

  const productIds = [...new Set(payload.items.map((item) => item.productId))];
  const [products, offer] = await Promise.all([
    getStorefrontProductsByIds(productIds),
    getPublicSiteOffer(),
  ]);
  const productsById = Object.fromEntries(products.map((p) => [p.id, p]));

  let subtotal = 0;
  const normalizedItems: {
    product: (typeof products)[number];
    qty: number;
    unitPrice: number;
    totalPrice: number;
  }[] = [];

  for (const item of payload.items) {
    const product = productsById[item.productId];
    if (!product) {
      throw new SiteOrderError(`El producto ${item.productId} ya no existe.`, 400);
    }
    const qty = Math.max(0, Math.floor(item.qty));
    if (qty < 1) {
      throw new SiteOrderError("La cantidad debe ser al menos 1.", 400);
    }
    const unitPrice = resolveStorefrontUnitPrice(product, tier);
    const linePrice = unitPrice * qty;
    subtotal += linePrice;
    normalizedItems.push({
      product,
      qty,
      unitPrice,
      totalPrice: Number(linePrice.toFixed(2)),
    });
  }

  subtotal = Number(subtotal.toFixed(2));
  const { discountUsd, totalAfterDiscountUsd } = computeSiteOfferOnSubtotal(
    subtotal,
    offer,
  );
  const merchandiseTotal = Number(totalAfterDiscountUsd.toFixed(2));

  const customerName =
    payload.name?.trim() || user.fullName?.trim() || "Cliente";
  const customerEmail =
    payload.email?.trim().toLowerCase() ||
    user.email?.trim().toLowerCase() ||
    PLACEHOLDER_CUSTOMER_EMAIL;

  const supabase = createSupabaseAdminClient();
  const { data: order, error: orderError } = await supabase
    .from("store_orders")
    .insert({
      user_id: user.id,
      customer_name: customerName,
      customer_email: customerEmail,
      stripe_session_id: null,
      status: "pending",
      locale,
      total_amount: merchandiseTotal,
      amount_subtotal: subtotal,
      amount_tax: 0,
      amount_shipping: 0,
      amount_discount: discountUsd,
      amount_shipping_base: 0,
      amount_shipping_surcharge: 0,
      shipping_method: "manual",
      stripe_amount_total: 0,
      stripe_payment_status: null,
      stripe_payment_intent: null,
    })
    .select(SITE_ORDER_SELECT)
    .maybeSingle();

  if (orderError || !order) {
    console.error("[store-orders] create pickup order", orderError);
    throw new SiteOrderError("No se pudo registrar la orden de recogida.", 500);
  }

  await recordStoreOrderStatusChange({
    orderId: order.id,
    status: "pending",
    previousStatus: null,
    // Auditoría de la súper cuenta: si la creó el personal actuando por
    // el cliente, la fila de creación guarda qué empleado fue.
    changedBy: staffId,
    note: PICKUP_ORDER_HISTORY_NOTE,
    supabase,
  });

  const { error: itemsError } = await supabase.from("store_order_items").insert(
    normalizedItems.map((line) => ({
      store_order_id: order.id,
      product_id: line.product.id,
      product_name: storefrontProductDisplayName(line.product, locale),
      product_sku: line.product.sku?.trim() || null,
      quantity: line.qty,
      unit_price: Number(line.unitPrice.toFixed(2)),
      total_price: Number(line.totalPrice.toFixed(2)),
    })),
  );
  if (itemsError) {
    console.error("[store-orders] create pickup order items", itemsError);
    throw new SiteOrderError("No se pudieron guardar las líneas de la orden.", 500);
  }

  await maybeSendPickupOrderEmails({
    orderId: order.id,
    locale,
    supabase,
  });

  return mapSiteOrderRow(order);
}

/**
 * Cancelación por el propio cliente de una orden de recogida PENDIENTE
 * (revisión UX 2026-12-15: la vista del cliente no ofrecía cancelar la
 * orden que el botón de recogida creaba). Solo el dueño de la orden,
 * solo si su historial la marca como recogida y solo mientras siga en
 * «pending» (sin confirmar y sin pagar): la actualización lleva la
 * misma condición de estado para cerrar la carrera con una
 * confirmación simultánea de la tienda.
 */
export async function cancelOwnPickupOrder(orderId: string): Promise<void> {
  const user = await getCurrentUserService();
  if (!user) {
    throw new SiteOrderError("Debes iniciar sesión.", 401);
  }
  const supabase = createSupabaseAdminClient();
  const { data: order, error } = await supabase
    .from("store_orders")
    .select("id, status, user_id")
    .eq("id", orderId)
    .maybeSingle();
  if (error || !order) {
    throw new SiteOrderError("La orden no existe.", 404);
  }
  if (order.user_id !== user.id) {
    throw new SiteOrderError("La orden no existe.", 404);
  }
  if (order.status !== "pending") {
    throw new SiteOrderError(
      "Solo se puede cancelar una orden pendiente de confirmación.",
      409,
    );
  }
  const { data: history } = await supabase
    .from("store_order_status_history")
    .select("note")
    .eq("store_order_id", orderId);
  if (!isPickupOrderHistory(history)) {
    throw new SiteOrderError(
      "Solo se pueden cancelar órdenes de recogida en tienda.",
      409,
    );
  }
  const { data: updated, error: updateError } = await supabase
    .from("store_orders")
    .update({ status: "cancelled" })
    .eq("id", orderId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (updateError || !updated) {
    throw new SiteOrderError(
      "La orden ya no está pendiente de confirmación.",
      409,
    );
  }
  await recordStoreOrderStatusChange({
    orderId,
    status: "cancelled",
    previousStatus: "pending",
    note: "cancelled_by_customer",
    supabase,
  });
}

function centsToMoney(cents?: number | null): number {
  if (cents == null || !Number.isFinite(cents)) return 0;
  return Number((cents / 100).toFixed(2));
}

type CheckoutSessionMoneyFields = {
  amount_subtotal: number;
  amount_tax: number;
  amount_shipping: number;
  amount_total: number;
  stripe_payment_status: string | null;
  stripe_payment_intent: string | null;
};

/** Importes de Checkout (Stripe Tax incluido en amount_tax / amount_total). */
function moneyFromCheckoutSession(
  session: Stripe.Checkout.Session,
): CheckoutSessionMoneyFields {
  const paymentIntent =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent && typeof session.payment_intent === "object"
        ? session.payment_intent.id
        : null;

  return {
    amount_subtotal: centsToMoney(session.amount_subtotal),
    amount_tax: centsToMoney(session.total_details?.amount_tax),
    amount_shipping: centsToMoney(session.total_details?.amount_shipping),
    amount_total: centsToMoney(session.amount_total),
    stripe_payment_status: session.payment_status ?? null,
    stripe_payment_intent: paymentIntent,
  };
}

function moneyPatchFromCheckoutSession(
  session: Stripe.Checkout.Session | null | undefined,
): Record<string, unknown> {
  if (!session) return {};
  const money = moneyFromCheckoutSession(session);
  return {
    amount_subtotal: money.amount_subtotal,
    amount_tax: money.amount_tax,
    amount_shipping: money.amount_shipping,
    total_amount: money.amount_total,
    stripe_amount_total: money.amount_total,
    stripe_payment_status: money.stripe_payment_status,
    stripe_payment_intent: money.stripe_payment_intent,
  };
}

/**
 * El evento de webhook a menudo trae `total_details` incompleto (tax en 0/null).
 * Siempre re-leemos la sesión para persistir tax/total reales de Stripe.
 */
async function retrieveCheckoutSessionForAmounts(
  session: Stripe.Checkout.Session,
): Promise<Stripe.Checkout.Session> {
  try {
    return await getStripeServer().checkout.sessions.retrieve(session.id);
  } catch (err) {
    console.warn("[store-orders] no se pudo re-leer sesión Stripe para importes", {
      sessionId: session.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return session;
  }
}

function productIdFromStripeLineItem(line: Stripe.LineItem): string | null {
  const price = line.price;
  if (!price || typeof price === "string") return null;
  const product = price.product;
  if (typeof product === "string") return null;
  if (
    product &&
    typeof product === "object" &&
    "deleted" in product &&
    (product as { deleted?: boolean }).deleted
  ) {
    return null;
  }
  const raw = (product as Stripe.Product | undefined)?.metadata?.product_id?.trim();
  return raw && isUuid(raw) ? raw : null;
}

/**
 * Si el cliente no llegó a registrar el pedido (carrito vacío en /exito, etc.),
 * crea filas desde la sesión de Stripe (metadata product_id en líneas del checkout).
 */
async function ensureStoreOrderForCheckoutSession(
  sessionId: string,
  supabase: ReturnType<typeof createSupabaseAdminClient>,
): Promise<StripeWebhookOrderRow> {
  const { data: existing } = await supabase
    .from("store_orders")
    .select("id, status, locale, customer_email")
    .eq("stripe_session_id", sessionId)
    .maybeSingle();
  if (existing?.id) {
    return {
      id: existing.id,
      status: (existing.status as SiteOrderStatus) ?? "confirmed",
      locale: (existing as { locale?: string | null }).locale ?? null,
      customer_email:
        (existing as { customer_email?: string | null }).customer_email ?? null,
    };
  }

  const stripe = getStripeServer();
  const full = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["line_items.data.price.product"],
  });

  const lines = full.line_items?.data ?? [];
  type LineRow = {
    product_id: string;
    product_name: string;
    product_sku: string | null;
    quantity: number;
    unit_price: number;
    total_price: number;
  };
  const itemRows: LineRow[] = [];

  for (const line of lines) {
    const productId = productIdFromStripeLineItem(line);
    if (!productId) {
      console.error("[store-orders] línea sin product_id en metadata de Stripe", line.id);
      continue;
    }
    const qty = line.quantity ?? 1;
    const subCents = line.amount_subtotal ?? 0;
    const unitPrice =
      qty > 0 ? Number((subCents / qty / 100).toFixed(2)) : 0;
    const totalPrice = Number((subCents / 100).toFixed(2));
    const priceProduct = line.price?.product;
    const nameFromProduct =
      typeof priceProduct === "object" &&
      priceProduct &&
      !("deleted" in priceProduct && (priceProduct as { deleted?: boolean }).deleted)
        ? (priceProduct as Stripe.Product).name?.trim()
        : undefined;
    const productName =
      line.description?.trim() || nameFromProduct || "Producto";

    itemRows.push({
      product_id: productId,
      product_name: productName,
      product_sku: null,
      quantity: qty,
      unit_price: unitPrice,
      total_price: totalPrice,
    });
  }

  if (itemRows.length === 0) {
    throw new Error(
      `[store-orders] no hay líneas válidas para la sesión ${sessionId} (falta metadata product_id en Checkout).`,
    );
  }

  const skuByProductId = Object.fromEntries(
    (
      await getStorefrontProductsByIds([
        ...new Set(itemRows.map((row) => row.product_id)),
      ])
    ).map((product) => [product.id, product.sku?.trim() || ""]),
  );
  for (const row of itemRows) {
    const sku = skuByProductId[row.product_id];
    row.product_sku = sku || null;
  }

  const customerEmail =
    stripeSessionCustomerEmail(full) || PLACEHOLDER_CUSTOMER_EMAIL;
  const shippingName =
    (
      full as Stripe.Response<Stripe.Checkout.Session> & {
        shipping_details?: { name?: string | null };
      }
    ).shipping_details?.name?.trim() ?? null;
  const customerName =
    full.customer_details?.name?.trim() ||
    shippingName ||
    "Cliente";

  const ref = full.client_reference_id?.trim();
  const userId = ref && isUuid(ref) ? ref : null;

  const paymentIntentId =
    typeof full.payment_intent === "string"
      ? full.payment_intent
      : full.payment_intent && typeof full.payment_intent === "object"
        ? full.payment_intent.id
        : null;

  const pricing = breakdownFromStripeMetadata(full.metadata);
  const locale = resolveCheckoutOrderLocale(
    full.metadata?.locale ?? full.metadata?.app_locale,
  );

  const insertOrder = {
    user_id: userId,
    customer_name: customerName,
    customer_email: customerEmail,
    stripe_session_id: full.id,
    status: "pending" as SiteOrderStatus,
    locale,
    total_amount: centsToMoney(full.amount_total),
    amount_subtotal: centsToMoney(full.amount_subtotal),
    amount_tax: centsToMoney(full.total_details?.amount_tax),
    amount_shipping: centsToMoney(full.total_details?.amount_shipping),
    amount_discount: pricing.amount_discount,
    amount_shipping_base: pricing.amount_shipping_base,
    amount_shipping_surcharge: pricing.amount_shipping_surcharge,
    shipping_method: pricing.shipping_method,
    stripe_amount_total: centsToMoney(full.amount_total),
    stripe_payment_status: full.payment_status ?? null,
    stripe_payment_intent: paymentIntentId,
  };

  const { data: inserted, error: orderErr } = await supabase
    .from("store_orders")
    .insert(insertOrder)
    .select("id, status, locale, customer_email")
    .maybeSingle();

  if (orderErr?.code === "23505") {
    const { data: dup } = await supabase
      .from("store_orders")
      .select("id, status, locale, customer_email")
      .eq("stripe_session_id", sessionId)
      .maybeSingle();
    if (dup?.id) {
      return {
        id: dup.id,
        status: (dup.status as SiteOrderStatus) ?? "confirmed",
        locale: (dup as { locale?: string | null }).locale ?? null,
        customer_email:
          (dup as { customer_email?: string | null }).customer_email ?? null,
      };
    }
  }

  if (orderErr || !inserted?.id) {
    console.error("[store-orders] insert pedido desde webhook", orderErr);
    throw orderErr ?? new Error("No se pudo crear el pedido desde Stripe.");
  }

  const orderId = inserted.id;

  const { error: itemsErr } = await supabase.from("store_order_items").insert(
    itemRows.map((r) => ({
      store_order_id: orderId,
      product_id: r.product_id,
      product_name: r.product_name,
      product_sku: r.product_sku,
      quantity: r.quantity,
      unit_price: r.unit_price,
      total_price: r.total_price,
    })),
  );
  if (itemsErr) {
    console.error("[store-orders] insert líneas desde webhook", itemsErr);
    throw itemsErr;
  }

  await saveStoreOrderShippingFromStripe(supabase, orderId, full);

  return {
    id: orderId,
    status: (inserted.status as SiteOrderStatus) ?? "pending",
    locale,
    customer_email: customerEmail,
  };
}

type StripeWebhookOrderRow = {
  id: string;
  status: SiteOrderStatus | string;
  locale?: string | null;
  customer_email?: string | null;
};

export async function syncOrderWithStripeSession(
  session: Stripe.Checkout.Session,
  eventId: string,
  eventType: string,
): Promise<void> {
  const supabase = createSupabaseAdminClient();
  const fullSession = await retrieveCheckoutSessionForAmounts(session);

  const existing = await supabase
    .from("store_orders")
    .select("id, status, locale, customer_email")
    .eq("stripe_session_id", fullSession.id)
    .maybeSingle();

  const order: StripeWebhookOrderRow = existing.data?.id
    ? {
        id: existing.data.id,
        status: existing.data.status,
        locale: existing.data.locale ?? null,
        customer_email: existing.data.customer_email ?? null,
      }
    : await ensureStoreOrderForCheckoutSession(fullSession.id, supabase);

  const { data: seenEvent } = await supabase
    .from("store_order_webhook_events")
    .select("id")
    .eq("store_order_id", order.id)
    .eq("stripe_event_id", eventId)
    .maybeSingle();

  const pricing = breakdownFromStripeMetadata(fullSession.metadata);
  const previousStatus = (order.status as SiteOrderStatus | undefined) ?? null;
  const money = moneyFromCheckoutSession(fullSession);

  const checkoutLocale = recognizedEmailLocale(
    fullSession.metadata?.locale ?? fullSession.metadata?.app_locale,
  );
  const localePatch = localePatchForExistingOrder(
    order.locale,
    checkoutLocale,
  );
  const stripeEmail = stripeSessionCustomerEmail(fullSession);
  const existingEmail = String(order.customer_email ?? "")
    .trim()
    .toLowerCase();
  console.info("[store-orders] webhook syncOrderWithStripeSession", {
    sessionId: fullSession.id,
    paymentStatus: fullSession.payment_status,
    amountTax: money.amount_tax,
    amountTotal: money.amount_total,
    metadataLocale: fullSession.metadata?.locale ?? null,
    sessionLocale: fullSession.locale ?? null,
    orderLocale: order.locale ?? null,
    localePatch: localePatch ?? null,
    previousStatus,
    duplicateEvent: Boolean(seenEvent?.id),
  });

  // Importes siempre desde la sesión re-leída (también en reintentos), para
  // corregir pedidos creados con amount_tax=0 antes de tener el tax de Stripe.
  const updates: Record<string, unknown> = {
    amount_subtotal: money.amount_subtotal,
    amount_tax: money.amount_tax,
    amount_shipping: money.amount_shipping,
    total_amount: money.amount_total,
    amount_discount: pricing.amount_discount,
    amount_shipping_base: pricing.amount_shipping_base,
    amount_shipping_surcharge: pricing.amount_shipping_surcharge,
    shipping_method: pricing.shipping_method,
    stripe_amount_total: money.amount_total,
    stripe_payment_status: money.stripe_payment_status,
    stripe_payment_intent: money.stripe_payment_intent,
    ...(localePatch ? { locale: localePatch } : {}),
    ...(stripeEmail && stripeEmail !== existingEmail
      ? { customer_email: stripeEmail }
      : {}),
  };

  const { error: upErr } = await supabase
    .from("store_orders")
    .update(updates)
    .eq("id", order.id);
  if (upErr) {
    console.error("[store-orders] actualizar tras webhook", upErr);
    throw upErr;
  }

  if (!seenEvent?.id) {
    await saveStoreOrderShippingFromStripe(supabase, order.id, fullSession);

    const { error: evErr } = await supabase.from("store_order_webhook_events").upsert(
      {
        store_order_id: order.id,
        stripe_event_id: eventId,
        event_type: eventType,
        payload: fullSession as unknown as Record<string, unknown>,
      },
      { onConflict: "store_order_id,stripe_event_id" },
    );
    if (evErr) {
      console.error("[store-orders] webhook event", evErr);
      throw evErr;
    }
  }

  // Inventory processing and email are intentionally placed OUTSIDE the
  // seenEvent block so that Stripe retries (for the same event or different
  // events of the same session) can re-attempt them if a transient error
  // previously prevented their completion. Both operations are idempotent.
  if (fullSession.payment_status === "paid") {
    const inventoryResult = await processOrderInventory(order.id, supabase);

    if (inventoryResult.status === "error") {
      // Transient DB error: throw so that the webhook handler returns 5xx
      // and Stripe schedules a retry. The event record is already persisted,
      // so the retry will skip the seenEvent block and attempt inventory again.
      throw new Error(
        `[INVENTORY] Error al procesar inventario para pedido ${order.id}: ${inventoryResult.error}`,
      );
    }

    if (inventoryResult.status === "conflict") {
      // El pedido queda pending (no confirmed) hasta que el admin resuelva el stock.
      console.warn("[INVENTORY] conflict - pedido requiere atención administrativa", {
        orderId: order.id,
        sessionId: fullSession.id,
        conflicts: inventoryResult.conflicts,
      });
      return;
    }

    await promotePendingOrderToConfirmed({
      supabase,
      orderId: order.id,
      previousStatus,
      note: "stripe_webhook",
    });

    // El pedido ya está persistido; un fallo de correo no debe devolver 5xx
    // a Stripe ni bloquear el registro del pago en BD.
    try {
      await maybeSendStoreOrderConfirmationEmail({
        orderId: order.id,
        session: fullSession,
        supabase,
      });
    } catch (err) {
      console.error("[ORDER_CONFIRMATION_EMAIL] envío tras webhook falló", {
        orderId: order.id,
        sessionId: fullSession.id,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }
}
