import { getAppBaseUrl } from "@/lib/app-url";
import { EMAIL_BRAND_NAME } from "@/lib/email/email-brand";
import { storeOrderAccountOrdersUrl } from "@/lib/email/order-confirmation-locale";
import { resolveAppLocale } from "@/lib/i18n/parse-locale";
import { sendPickupOrderRequestEmail } from "@/lib/email/sendPickupOrderRequestEmail";
import { sendAdminPickupOrderEmail } from "@/lib/email/sendAdminPickupOrderEmail";
import { mapOrderEmailLineItems } from "@/lib/email/map-order-email-line-items.server";
import type { OrderConfirmationLineItem } from "@/lib/email/templates/orderConfirmationTemplate";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { getPublicSiteContact } from "@/lib/site-contact.server";
import { PICKUP_ORDER_HISTORY_NOTE } from "@/lib/store-order-pickup";

type SupabaseAdmin = ReturnType<typeof createSupabaseAdminClient>;

function parseMoney(value: string | number | null | undefined): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

function formatMoney(value: string | number | null | undefined): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(parseMoney(value));
}

function formatOrderDate(iso: string, locale: "es" | "en"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(locale === "en" ? "en-US" : "es-ES", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * Avisos al crear una orden de recogida en tienda (pending):
 * correo a la compañía (recibida, pendiente de confirmación) y alerta
 * interna al correo de Ajustes, como las demás alertas admin del sitio.
 * No lanza error si falla el correo.
 */
export async function maybeSendPickupOrderEmails(input: {
  orderId: string;
  locale?: "es" | "en" | string | null;
  supabase?: SupabaseAdmin;
}): Promise<{ sent: boolean }> {
  const supabase = input.supabase ?? createSupabaseAdminClient();
  const appUrl = getAppBaseUrl();

  const { data: order, error } = await supabase
    .from("store_orders")
    .select(
      "id, order_number, customer_name, customer_email, user_id, status, locale, created_at, total_amount, amount_subtotal, amount_discount, store_order_items ( product_id, product_name, product_sku, quantity, unit_price, total_price )",
    )
    .eq("id", input.orderId)
    .maybeSingle();

  if (error || !order) {
    console.error("[email] recogida: no se pudo cargar la orden", error);
    return { sent: false };
  }

  if (order.status !== "pending") {
    return { sent: false };
  }

  // Solo órdenes de recogida: la marca vive en la nota de creación del historial.
  const { data: marker } = await supabase
    .from("store_order_status_history")
    .select("id")
    .eq("store_order_id", order.id)
    .eq("note", PICKUP_ORDER_HISTORY_NOTE)
    .limit(1)
    .maybeSingle();
  if (!marker) {
    return { sent: false };
  }

  const locale = resolveAppLocale(input.locale, order.locale);

  const email = String(order.customer_email ?? "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    console.warn("[email] recogida: correo inválido", input.orderId);
    return { sent: false };
  }

  const itemsRaw = order.store_order_items ?? [];
  const items: OrderConfirmationLineItem[] = await mapOrderEmailLineItems(
    supabase,
    Array.isArray(itemsRaw) ? itemsRaw : [],
    { appUrl, fallbackProductName: "Producto" },
  );

  if (items.length === 0) {
    console.warn("[email] recogida: sin líneas", input.orderId);
    return { sent: false };
  }

  const orderNumber =
    String(order.order_number ?? "").trim() || String(order.id).slice(0, 8);

  const contact = await getPublicSiteContact();
  const pickupAddressLines = [
    EMAIL_BRAND_NAME,
    ...contact.address
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean),
  ];

  let customerSent = false;
  try {
    const result = await sendPickupOrderRequestEmail(email, {
      locale,
      customerName: String(order.customer_name ?? "Cliente"),
      orderNumber,
      orderDate: formatOrderDate(String(order.created_at ?? ""), locale),
      items,
      amountSubtotal: parseMoney(order.amount_subtotal),
      amountDiscount: parseMoney(order.amount_discount),
      merchandiseTotal: parseMoney(order.total_amount),
      pickupAddressLines,
      orderLookupUrl: `${appUrl}/order-lookup`,
      profileOrdersUrl: storeOrderAccountOrdersUrl(appUrl, order.user_id),
    });
    customerSent = result.sent;
    if (result.sent) {
      console.info("[email] aviso de recogida enviado a la compañía", {
        orderId: input.orderId,
        orderNumber,
        to: email,
      });
    }
  } catch (err) {
    console.error("[email] recogida: error inesperado (cliente)", err);
  }

  try {
    const adminResult = await sendAdminPickupOrderEmail({
      orderNumber,
      orderId: String(order.id),
      customerName: String(order.customer_name ?? "Cliente"),
      customerEmail: email,
      totalAmount: formatMoney(order.total_amount),
      items: items.map((item) => ({
        productName: item.productName,
        productSku: item.productSku ?? null,
        quantity: item.quantity,
        totalPrice: formatMoney(item.totalPrice),
      })),
      adminOrdersUrl: `${appUrl}/admin/orders`,
    });
    if (adminResult.sent) {
      console.info("[email] alerta admin de recogida enviada", {
        orderId: input.orderId,
        orderNumber,
      });
    }
  } catch (err) {
    console.error("[email] recogida: error inesperado (admin)", err);
  }

  return { sent: customerSent };
}
