import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { maybeSendStoreOrderConfirmationEmail } from "@/modules/commerce/store-order-confirmation-email.service";
import { maybeSendStoreOrderStatusEmail } from "@/modules/commerce/store-order-status-email.service";
import { recordStoreOrderStatusChange } from "@/modules/commerce/store-order-status-history";
import type { StoreOrderStatusHistoryRow } from "@/modules/commerce/store-order-status-history";
import { processOrderInventory } from "@/modules/commerce/inventory.service";
import { SiteOrderStatus } from "./store-orders.service";
import {
  PICKUP_ORDER_HISTORY_NOTE,
  SHOPIFY_PAYMENT_CONFIRMED_NOTE,
  SHOPIFY_PAYMENT_LINK_NOTE_PREFIX,
  parseShopifyPaymentLinkNote,
} from "@/lib/store-order-pickup";

/** ¿La orden es de recogida en tienda? Su marca es la nota de creación. */
async function repoOrderIsPickup(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  orderId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("store_order_status_history")
    .select("id")
    .eq("store_order_id", orderId)
    .eq("note", PICKUP_ORDER_HISTORY_NOTE)
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}
import type { AdminTablePage, AdminTableQuery } from "@/lib/admin/server-table";

export type { StoreOrderStatusHistoryRow };

export type AdminStoreOrderRow = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_email: string;
  status: SiteOrderStatus;
  inventory_status: "processed" | "conflict" | null;
  total_amount: string;
  amount_subtotal: string;
  amount_tax: string;
  amount_shipping: string;
  amount_discount: string;
  amount_shipping_base: string;
  amount_shipping_surcharge: string;
  shipping_method: "automatic" | "manual";
  /** Orden «Recoger en tienda» de compañía (marca en el historial). */
  is_pickup: boolean;
  /** Enlace de pago de Shopify de la recogida (nota del puente de pago). */
  shopify_payment_url: string | null;
  /** El pago de Shopify de la recogida ya quedó confirmado. */
  shopify_paid: boolean;
  stripe_amount_total: string;
  stripe_payment_status: string | null;
  stripe_session_id: string | null;
  locale: string | null;
  created_at: string;
};

export type AdminStoreOrderItemRow = {
  product_name: string;
  product_sku: string | null;
  quantity: number;
  unit_price: string;
  total_price: string;
};

export type AdminStoreOrderShippingAddressRow = {
  recipient_name: string;
  recipient_phone: string;
  recipient_email: string | null;
  address_line: string;
  address_line_2: string | null;
  city: string;
  state: string | null;
  postal_code: string;
  country: string;
};

export type AdminStoreOrdersPageQuery = AdminTableQuery & {
  status: SiteOrderStatus | null;
  shippingMethod: "automatic" | "manual" | null;
  conflictOnly: boolean;
};

export type AdminStoreOrdersPage = AdminTablePage<AdminStoreOrderRow> & {
  /** Pedidos con conflicto de inventario en total (aviso superior), sin filtros. */
  conflictCount: number;
};

function formatOrdersQueryError(error: { message: string; code?: string }): Error {
  return new Error(
    [error.message, error.code ? `(${error.code})` : ""].filter(Boolean).join(" "),
  );
}

/**
 * Página del listado de pedidos del admin: búsqueda, filtros, orden y paginación en SQL
 * (`admin_store_orders_page`, con la RLS de la sesión) y después las filas de la página.
 */
export async function repoListAdminStoreOrdersPage(
  query: AdminStoreOrdersPageQuery,
): Promise<AdminStoreOrdersPage> {
  const supabase = await createSupabaseServerClient();
  const { data: pageData, error: pageError } = await supabase.rpc(
    "admin_store_orders_page",
    {
      p_search: query.q || null,
      p_status: query.status,
      p_shipping_method: query.shippingMethod,
      p_conflict_only: query.conflictOnly,
      p_sort: query.sort?.id ?? null,
      p_desc: query.sort?.desc ?? false,
      p_page: query.pageIndex,
      p_page_size: query.pageSize,
    },
  );
  if (pageError) throw formatOrdersQueryError(pageError);

  const page = (pageData ?? {}) as {
    ids?: unknown;
    row_count?: unknown;
    page?: unknown;
    conflict_count?: unknown;
  };
  const ids = Array.isArray(page.ids) ? page.ids.map(String) : [];
  const rows = ids.length > 0 ? await repoListAdminStoreOrdersByIds(ids) : [];
  const byId = new Map(rows.map((row) => [row.id, row]));

  return {
    rows: ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    }),
    rowCount: Number(page.row_count ?? 0),
    pageIndex: Number(page.page ?? 0),
    conflictCount: Number(page.conflict_count ?? 0),
  };
}

async function repoListAdminStoreOrdersByIds(
  ids: string[],
): Promise<AdminStoreOrderRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("store_orders")
    .select(
      "id, order_number, customer_name, customer_email, status, inventory_status, total_amount, amount_subtotal, amount_tax, amount_shipping, amount_discount, amount_shipping_base, amount_shipping_surcharge, shipping_method, stripe_amount_total, stripe_payment_status, stripe_session_id, locale, created_at",
    )
    .in("id", ids);

  if (error) throw formatOrdersQueryError(error);

  // Marca de recogida en tienda: nota de creación en el historial.
  const pickupIds = new Set<string>();
  if (data && data.length > 0) {
    const { data: markers } = await supabase
      .from("store_order_status_history")
      .select("store_order_id")
      .in(
        "store_order_id",
        data.map((row) => String(row.id)),
      )
      .eq("note", PICKUP_ORDER_HISTORY_NOTE);
    for (const marker of markers ?? []) {
      pickupIds.add(String(marker.store_order_id));
    }
  }

  // Pago por Shopify de las recogidas: enlace (nota del puente en la fila
  // «confirmed») y confirmación del pago (nota al avanzar a «processing»).
  const shopifyPaymentUrlById = new Map<string, string>();
  const shopifyPaidIds = new Set<string>();
  if (pickupIds.size > 0) {
    const { data: paymentNotes } = await supabase
      .from("store_order_status_history")
      .select("store_order_id, note")
      .in("store_order_id", [...pickupIds])
      .like("note", "shopify_payment%");
    for (const row of paymentNotes ?? []) {
      const orderId = String(row.store_order_id);
      const note = row.note != null ? String(row.note) : "";
      if (note === SHOPIFY_PAYMENT_CONFIRMED_NOTE) {
        shopifyPaidIds.add(orderId);
      } else if (note.startsWith(SHOPIFY_PAYMENT_LINK_NOTE_PREFIX)) {
        const link = parseShopifyPaymentLinkNote(note);
        if (link) shopifyPaymentUrlById.set(orderId, link.invoiceUrl);
      }
    }
  }

  return (
    data?.map((row) => ({
      id: String(row.id),
      order_number: String(row.order_number ?? "").trim() || String(row.id),
      customer_name: String(row.customer_name),
      customer_email: String(row.customer_email),
      status: row.status as SiteOrderStatus,
      inventory_status:
        row.inventory_status === "processed" || row.inventory_status === "conflict"
          ? row.inventory_status
          : null,
      total_amount: String(row.total_amount),
      amount_subtotal: String(row.amount_subtotal),
      amount_tax: String(row.amount_tax),
      amount_shipping: String(row.amount_shipping),
      amount_discount: String(row.amount_discount ?? 0),
      amount_shipping_base: String(row.amount_shipping_base ?? 0),
      amount_shipping_surcharge: String(row.amount_shipping_surcharge ?? 0),
      shipping_method:
        row.shipping_method === "manual" ? "manual" : "automatic",
      is_pickup: pickupIds.has(String(row.id)),
      shopify_payment_url: shopifyPaymentUrlById.get(String(row.id)) ?? null,
      shopify_paid: shopifyPaidIds.has(String(row.id)),
      stripe_amount_total: String(row.stripe_amount_total),
      stripe_payment_status: row.stripe_payment_status ?? null,
      stripe_session_id: row.stripe_session_id ?? null,
      locale: row.locale ?? null,
      created_at: String(row.created_at),
    })) ?? []
  );
}

export type UpdateStoreOrderStatusResult = {
  status: SiteOrderStatus;
  amount_shipping: string;
  total_amount: string;
};

/**
 * Flujo de estados de una orden de recogida en tienda:
 * pendiente → confirmada → (procesando = pagada) → (enviando = lista para
 * recoger) → (completada = recogida), o cancelada.
 *
 * Diferencias con el pedido manual de envío: confirmar NO pide monto de
 * envío (la orden no lleva envío) y no se envían los correos de estado
 * pensados para envíos; la compañía sigue el estado en su cuenta.
 * Al confirmar se descuenta el inventario, igual que en la confirmación
 * manual: es el compromiso de surtir la orden.
 */
async function updatePickupStoreOrderStatus(input: {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  orderId: string;
  current: {
    status: string;
    amount_shipping: string | number | null;
    total_amount: string | number | null;
  };
  status: SiteOrderStatus;
  changedBy?: string | null;
}): Promise<UpdateStoreOrderStatusResult> {
  const { supabase, orderId, status } = input;
  const previousStatus = input.current.status as SiteOrderStatus;
  const result: UpdateStoreOrderStatusResult = {
    status,
    amount_shipping: String(input.current.amount_shipping ?? 0),
    total_amount: String(input.current.total_amount ?? 0),
  };

  if (previousStatus === status) {
    return result;
  }

  // Desde pendiente solo se puede confirmar o cancelar.
  if (
    previousStatus === "pending" &&
    status !== "confirmed" &&
    status !== "cancelled"
  ) {
    throw new Error("MANUAL_CONFIRM_REQUIRED");
  }

  const { error } = await supabase
    .from("store_orders")
    .update({ status })
    .eq("id", orderId);
  if (error) {
    throw new Error(
      [error.message, error.code ? `(${error.code})` : ""]
        .filter(Boolean)
        .join(" "),
    );
  }

  await recordStoreOrderStatusChange({
    orderId,
    status,
    previousStatus,
    changedBy: input.changedBy ?? null,
  });

  if (previousStatus === "pending" && status === "confirmed") {
    const adminSupabase = createSupabaseAdminClient();
    const inventoryResult = await processOrderInventory(orderId, adminSupabase);

    if (inventoryResult.status === "conflict") {
      // El RPC deja la orden en pending cuando no hay stock suficiente.
      console.warn(
        "[INVENTORY] conflict en confirmación de recogida - queda pending",
        { orderId, conflicts: inventoryResult.conflicts },
      );
      return { ...result, status: "pending" };
    }

    if (inventoryResult.status === "error") {
      // Sin mecanismo de reintento automático: se anota y la confirmación
      // sigue visible; el inventario se puede reprocesar desde el panel.
      console.error(
        "[INVENTORY] error al procesar inventario en confirmación de recogida",
        { orderId, error: inventoryResult.error },
      );
    }
  }

  return result;
}

export async function repoUpdateStoreOrderStatus(
  orderId: string,
  status: SiteOrderStatus,
  amountShipping?: number,
  changedBy?: string | null,
): Promise<UpdateStoreOrderStatusResult> {
  const supabase = await createSupabaseServerClient();
  const { data: current, error: fetchError } = await supabase
    .from("store_orders")
    .select(
      "status, shipping_method, amount_subtotal, amount_discount, amount_shipping, total_amount",
    )
    .eq("id", orderId)
    .maybeSingle();
  if (fetchError) {
    throw new Error(
      [fetchError.message, fetchError.code ? `(${fetchError.code})` : ""]
        .filter(Boolean)
        .join(" "),
    );
  }
  if (!current) {
    throw new Error("ORDER_NOT_FOUND");
  }

  const previousStatus = current.status as SiteOrderStatus;

  // Órdenes de recogida en tienda: flujo propio (ver updatePickupStoreOrderStatus).
  if (await repoOrderIsPickup(supabase, orderId)) {
    return updatePickupStoreOrderStatus({
      supabase,
      orderId,
      current,
      status,
      changedBy,
    });
  }

  if (
    current.shipping_method === "automatic" &&
    (status === "pending" || status === "cancelled")
  ) {
    throw new Error("STATUS_NOT_ALLOWED");
  }

  // Pedidos manuales pendientes: primero confirmar (con envío) antes de avanzar.
  if (
    current.shipping_method === "manual" &&
    current.status === "pending" &&
    status !== "pending" &&
    status !== "confirmed" &&
    status !== "cancelled"
  ) {
    throw new Error("MANUAL_CONFIRM_REQUIRED");
  }

  const isManualPendingConfirm =
    current.status === "pending" &&
    current.shipping_method === "manual" &&
    status === "confirmed";

  if (isManualPendingConfirm) {
    if (
      typeof amountShipping !== "number" ||
      !Number.isFinite(amountShipping) ||
      amountShipping <= 0
    ) {
      throw new Error("SHIPPING_AMOUNT_REQUIRED");
    }
    const shipping = Number(amountShipping.toFixed(2));
    const subtotal = Number(current.amount_subtotal ?? 0);
    const discount = Number(current.amount_discount ?? 0);
    const totalAmount = Number((subtotal - discount + shipping).toFixed(2));
    const { error } = await supabase
      .from("store_orders")
      .update({
        status,
        amount_shipping: shipping,
        total_amount: totalAmount,
      })
      .eq("id", orderId);
    if (error) {
      throw new Error(
        [error.message, error.code ? `(${error.code})` : ""]
          .filter(Boolean)
          .join(" "),
      );
    }
    if (previousStatus !== status) {
      await recordStoreOrderStatusChange({
        orderId,
        status,
        previousStatus,
        changedBy: changedBy ?? null,
      });
    }

    // Process inventory atomically after confirming the manual order.
    // For manual orders the admin's confirmation is the equivalent of
    // Stripe's payment_status = 'paid' — it is the authoritative signal that
    // the order will be fulfilled.
    const adminSupabase = createSupabaseAdminClient();
    const inventoryResult = await processOrderInventory(orderId, adminSupabase);

    if (inventoryResult.status === "conflict") {
      console.warn(
        "[INVENTORY] conflict en confirmación manual de pedido - queda pending",
        { orderId, conflicts: inventoryResult.conflicts },
      );
      return {
        status: "pending",
        amount_shipping: String(shipping),
        total_amount: String(totalAmount),
      };
    }

    if (inventoryResult.status === "error") {
      // Transient DB error. Unlike the Stripe webhook path, there is no
      // automatic retry mechanism here. Log the error and continue so the
      // admin at least gets feedback that the order was confirmed.
      // The inventory can be reprocessed manually via Supabase Studio or by
      // re-triggering this confirmation.
      console.error(
        "[INVENTORY] error al procesar inventario en confirmación manual",
        { orderId, error: inventoryResult.error },
      );
      // Fall through to send the email anyway (admin is aware of the context).
    }

    await maybeSendStoreOrderConfirmationEmail({
      orderId,
      supabase: adminSupabase,
    });

    return {
      status,
      amount_shipping: String(shipping),
      total_amount: String(totalAmount),
    };
  }

  const { error } = await supabase
    .from("store_orders")
    .update({ status })
    .eq("id", orderId);
  if (error) {
    throw new Error(
      [error.message, error.code ? `(${error.code})` : ""].filter(Boolean).join(" "),
    );
  }
  if (previousStatus !== status) {
    await recordStoreOrderStatusChange({
      orderId,
      status,
      previousStatus,
      changedBy: changedBy ?? null,
    });
    await maybeSendStoreOrderStatusEmail({
      orderId,
      status,
      supabase: createSupabaseAdminClient(),
    });
  }
  return {
    status,
    amount_shipping: String(current.amount_shipping ?? 0),
    total_amount: String(current.total_amount ?? 0),
  };
}

export async function repoListAdminStoreOrderItems(
  orderId: string,
): Promise<AdminStoreOrderItemRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("store_order_items")
    .select("product_name, product_sku, quantity, unit_price, total_price")
    .eq("store_order_id", orderId)
    .order("product_name", { ascending: true });
  if (error) {
    throw new Error(
      [error.message, error.code ? `(${error.code})` : ""].filter(Boolean).join(" "),
    );
  }
  return (
    data?.map((row) => ({
      product_name: String(row.product_name),
      product_sku:
        typeof row.product_sku === "string" && row.product_sku.trim()
          ? row.product_sku.trim()
          : null,
      quantity: Number(row.quantity ?? 0),
      unit_price: String(row.unit_price ?? "0"),
      total_price: String(row.total_price ?? "0"),
    })) ?? []
  );
}

export async function repoGetAdminStoreOrderShippingAddress(
  orderId: string,
): Promise<AdminStoreOrderShippingAddressRow | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("store_order_shipping_addresses")
    .select(
      "recipient_name, recipient_phone, recipient_email, address_line, address_line_2, city, state, postal_code, country",
    )
    .eq("store_order_id", orderId)
    .maybeSingle();
  if (error) {
    throw new Error(
      [error.message, error.code ? `(${error.code})` : ""].filter(Boolean).join(" "),
    );
  }
  if (!data) return null;
  return {
    recipient_name: String(data.recipient_name),
    recipient_phone: String(data.recipient_phone),
    recipient_email: data.recipient_email
      ? String(data.recipient_email)
      : null,
    address_line: String(data.address_line),
    address_line_2: data.address_line_2 ? String(data.address_line_2) : null,
    city: String(data.city),
    state: data.state ? String(data.state) : null,
    postal_code: String(data.postal_code),
    country: String(data.country ?? "US"),
  };
}

export async function repoListAdminStoreOrderStatusHistory(
  orderId: string,
): Promise<StoreOrderStatusHistoryRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("store_order_status_history")
    .select("id, status, previous_status, note, created_at, changed_by")
    .eq("store_order_id", orderId)
    .order("created_at", { ascending: true });
  if (error) {
    throw new Error(
      [error.message, error.code ? `(${error.code})` : ""].filter(Boolean).join(" "),
    );
  }

  const rows = data ?? [];
  const changerIds = [
    ...new Set(
      rows
        .map((row) =>
          row.changed_by != null && String(row.changed_by).trim() !== ""
            ? String(row.changed_by)
            : null,
        )
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const nameById = new Map<string, string>();
  if (changerIds.length > 0) {
    const { data: profiles, error: profilesError } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", changerIds);
    if (profilesError) {
      console.error(
        "[store-order-status-history] profiles",
        profilesError.message,
      );
    } else {
      for (const profile of profiles ?? []) {
        const name =
          profile.full_name != null && String(profile.full_name).trim() !== ""
            ? String(profile.full_name).trim()
            : null;
        if (name) nameById.set(String(profile.id), name);
      }
    }
  }

  return rows.map((row) => {
    const changedBy =
      row.changed_by != null ? String(row.changed_by) : null;
    return {
      id: String(row.id),
      status: row.status as SiteOrderStatus,
      previousStatus: row.previous_status
        ? (row.previous_status as SiteOrderStatus)
        : null,
      changedByName: changedBy ? (nameById.get(changedBy) ?? null) : null,
      note: row.note != null ? String(row.note) : null,
      createdAt: String(row.created_at),
    };
  });
}
