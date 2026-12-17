/**
 * Vista total de órdenes para la cuenta especial del personal.
 *
 * Orden de Jose (2026-12-17 07:33): desde la súper cuenta se deben ver
 * TODAS las órdenes puestas en la tienda, de compañías, de clientes
 * finales registrados y de clientes NO registrados.
 *
 * El universo real de órdenes vive en dos sitios:
 * - Shopify: el checkout actual crea las órdenes allí y NO pasan por
 *   `store_orders` (ver `shopify-checkout.service.ts`). Ahí están las
 *   órdenes de invitados y la mayoría de las de clientes: sin esta
 *   lectura, la consola no las veía de ninguna forma.
 * - `store_orders` (web): órdenes del checkout anterior (Stripe),
 *   recogidas en tienda, cotizaciones manuales y las que el personal
 *   monta con enlace de pago.
 *
 * Esta vista es SOLO LECTURA: no captura cobros (la captura manual la
 * hace Jose en Shopify), no modifica ni cancela nada. Cada orden de
 * Shopify lleva su enlace al panel de Shopify para localizarla al
 * momento de capturar.
 *
 * Clasificación del comprador:
 * - Compañía: la orden web es de una cuenta BUSINESS, o la de Shopify
 *   trae la marca del pago de compañía, o su correo es de una cuenta
 *   BUSINESS de la web.
 * - Cliente final: cuenta CLIENT de la web (por `user_id` o por correo).
 * - Sin cuenta (invitado): no hay cuenta web que corresponda.
 *
 * Estado de pago unificado: paid, authorized (RETENIDO en Shopify,
 * pendiente de la captura de Jose), pending, partially_paid,
 * refunded, voided.
 */
import {
  adminFetch,
  ShopifyAdminError,
} from "@/lib/shopify/admin-client";
import {
  getShopifyAdminConfig,
  ShopifyConfigError,
} from "@/lib/shopify/config";
import {
  PICKUP_ORDER_HISTORY_NOTE,
  SHOPIFY_PAYMENT_CONFIRMED_NOTE,
  parseShopifyPaymentLinkNote,
} from "@/lib/store-order-pickup";
import { isStaffAppMetadata } from "@/lib/staff-act-as";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";

export type StaffOrderBuyerType = "business" | "client" | "guest";

export type StaffOrderPaymentStatus =
  | "paid"
  | "authorized"
  | "pending"
  | "partially_paid"
  | "refunded"
  | "voided";

export type StaffUnifiedOrder = {
  key: string;
  source: "shopify" | "web";
  orderNumber: string;
  /** Id numérico de la orden en Shopify, si la orden vive allí. */
  shopifyOrderId: string | null;
  /** Enlace a la orden en el panel de Shopify (para capturar allí). */
  shopifyAdminUrl: string | null;
  buyerType: StaffOrderBuyerType;
  customerName: string;
  customerEmail: string | null;
  createdAt: string;
  items: { title: string; quantity: number }[];
  total: number;
  currency: string;
  paymentStatus: StaffOrderPaymentStatus;
  /** Estado crudo de la fuente (p. ej. AUTHORIZED, confirmed). */
  paymentStatusRaw: string;
  /** Estado operativo: cumplimiento en Shopify o estado web. */
  orderStatus: string | null;
  /** Correo del empleado que la montó, si la creó el personal. */
  createdByStaffEmail: string | null;
};

export type StaffOrdersResult = {
  orders: StaffUnifiedOrder[];
  total: number;
  page: number;
  pageCount: number;
  /** false cuando Shopify no se pudo leer en esta carga. */
  shopifyAvailable: boolean;
  /** Motivo legible cuando `shopifyAvailable` es false. */
  shopifyError: string | null;
};

const WEB_WINDOW = 500;
const SHOPIFY_PAGE_SIZE = 50;
const SHOPIFY_MAX_PAGES = 6; // hasta 300 órdenes de Shopify por carga

function shopifyStoreHandle(): string | null {
  const domain = process.env.SHOPIFY_STORE_DOMAIN?.trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  if (!domain) return null;
  return domain.replace(/\.myshopify\.com$/i, "");
}

function shopifyAdminOrderUrl(orderGid: string | null): string | null {
  if (!orderGid) return null;
  const handle = shopifyStoreHandle();
  const numericId = orderGid.split("/").pop();
  if (!handle || !numericId) return null;
  return `https://admin.shopify.com/store/${handle}/orders/${numericId}`;
}

/* ------------------------------------------------------------------ */
/* Mapa correo → tipo de comprador según las cuentas de la web         */
/* ------------------------------------------------------------------ */

async function buildEmailBuyerMap(): Promise<Map<string, StaffOrderBuyerType>> {
  const admin = createSupabaseAdminClient();
  const emailById = new Map<string, string>();
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw error;
    for (const u of data.users) {
      if (u.email) emailById.set(u.id, u.email.trim().toLowerCase());
      if (isStaffAppMetadata(u.app_metadata)) {
        // El personal no es comprador: su correo no clasifica órdenes.
        emailById.delete(u.id);
      }
    }
    if (data.users.length < 200 || page >= 25) break;
    page += 1;
  }
  const { data: profiles, error: profilesError } = await admin
    .from("profiles")
    .select("id, role")
    .in("role", ["CLIENT", "BUSINESS"]);
  if (profilesError) throw profilesError;
  const map = new Map<string, StaffOrderBuyerType>();
  for (const p of profiles ?? []) {
    const email = emailById.get(String(p.id));
    if (!email) continue;
    map.set(email, p.role === "BUSINESS" ? "business" : "client");
  }
  return map;
}

/* ------------------------------------------------------------------ */
/* Órdenes web (`store_orders`)                                        */
/* ------------------------------------------------------------------ */

type WebOrderDraft = StaffUnifiedOrder & { draftOrderId: string | null };

function webPaymentStatus(input: {
  status: string;
  stripePaymentStatus: string | null;
  isPickup: boolean;
  hasPaymentLink: boolean;
  paymentConfirmed: boolean;
}): { paymentStatus: StaffOrderPaymentStatus; raw: string } {
  if (input.status === "cancelled") return { paymentStatus: "voided", raw: "cancelled" };
  if (input.stripePaymentStatus === "paid") return { paymentStatus: "paid", raw: "paid" };
  if (input.paymentConfirmed) return { paymentStatus: "paid", raw: "shopify_confirmed" };
  if (input.isPickup) return { paymentStatus: "pending", raw: "pickup_unpaid" };
  if (input.hasPaymentLink) return { paymentStatus: "pending", raw: "payment_link_unpaid" };
  if (input.stripePaymentStatus) {
    return { paymentStatus: "pending", raw: input.stripePaymentStatus };
  }
  return { paymentStatus: "pending", raw: input.status };
}

async function listWebOrders(): Promise<WebOrderDraft[]> {
  const admin = createSupabaseAdminClient();
  const { data: rows, error } = await admin
    .from("store_orders")
    .select(
      "id, order_number, user_id, customer_name, customer_email, status, stripe_payment_status, total_amount, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(WEB_WINDOW);
  if (error) throw error;
  if (!rows || rows.length === 0) return [];

  const ids = rows.map((r) => String(r.id));
  const userIds = [
    ...new Set(rows.map((r) => r.user_id).filter((v): v is string => Boolean(v))),
  ];

  const [itemsRes, historyRes, profilesRes, authUsersRes] = await Promise.all([
    admin
      .from("store_order_items")
      .select("store_order_id, product_name, quantity")
      .in("store_order_id", ids),
    admin
      .from("store_order_status_history")
      .select("store_order_id, changed_by, note")
      .in("store_order_id", ids),
    userIds.length
      ? admin.from("profiles").select("id, role").in("id", userIds)
      : Promise.resolve({ data: [], error: null }),
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);
  if (itemsRes.error) throw itemsRes.error;
  if (historyRes.error) throw historyRes.error;
  if (profilesRes.error) throw profilesRes.error;

  const roleByUserId = new Map<string, string>(
    (profilesRes.data ?? []).map((p) => [String(p.id), String(p.role)]),
  );
  const staffEmailById = new Map<string, string>();
  for (const u of authUsersRes.data?.users ?? []) {
    if (u.email && isStaffAppMetadata(u.app_metadata)) {
      staffEmailById.set(u.id, u.email);
    }
  }

  const itemsByOrder = new Map<string, { title: string; quantity: number }[]>();
  for (const item of itemsRes.data ?? []) {
    const oid = String(item.store_order_id);
    const list = itemsByOrder.get(oid) ?? [];
    list.push({
      title: String(item.product_name ?? ""),
      quantity: Number(item.quantity ?? 0),
    });
    itemsByOrder.set(oid, list);
  }

  const flagsByOrder = new Map<
    string,
    {
      isPickup: boolean;
      hasPaymentLink: boolean;
      paymentConfirmed: boolean;
      draftOrderId: string | null;
      createdByStaffEmail: string | null;
    }
  >();
  for (const h of historyRes.data ?? []) {
    const oid = String(h.store_order_id);
    const flags = flagsByOrder.get(oid) ?? {
      isPickup: false,
      hasPaymentLink: false,
      paymentConfirmed: false,
      draftOrderId: null,
      createdByStaffEmail: null,
    };
    const note = typeof h.note === "string" ? h.note : null;
    if (note === PICKUP_ORDER_HISTORY_NOTE) flags.isPickup = true;
    if (note === SHOPIFY_PAYMENT_CONFIRMED_NOTE) flags.paymentConfirmed = true;
    const link = parseShopifyPaymentLinkNote(note);
    if (link) {
      flags.hasPaymentLink = true;
      flags.draftOrderId = link.draftOrderId;
    }
    if (!flags.createdByStaffEmail && h.changed_by) {
      flags.createdByStaffEmail = staffEmailById.get(String(h.changed_by)) ?? null;
    }
    flagsByOrder.set(oid, flags);
  }

  return rows.map((r) => {
    const flags = flagsByOrder.get(String(r.id)) ?? {
      isPickup: false,
      hasPaymentLink: false,
      paymentConfirmed: false,
      draftOrderId: null,
      createdByStaffEmail: null,
    };
    const role = r.user_id ? roleByUserId.get(String(r.user_id)) : undefined;
    const buyerType: StaffOrderBuyerType = !r.user_id
      ? "guest"
      : role === "BUSINESS"
        ? "business"
        : "client";
    const payment = webPaymentStatus({
      status: String(r.status),
      stripePaymentStatus:
        typeof r.stripe_payment_status === "string" ? r.stripe_payment_status : null,
      isPickup: flags.isPickup,
      hasPaymentLink: flags.hasPaymentLink,
      paymentConfirmed: flags.paymentConfirmed,
    });
    return {
      key: `web:${String(r.id)}`,
      source: "web" as const,
      orderNumber: String(r.order_number ?? r.id),
      shopifyOrderId: null,
      shopifyAdminUrl: null,
      buyerType,
      customerName: String(r.customer_name ?? ""),
      customerEmail:
        typeof r.customer_email === "string" ? r.customer_email : null,
      createdAt: String(r.created_at),
      items: itemsByOrder.get(String(r.id)) ?? [],
      total: Number(r.total_amount ?? 0),
      currency: "USD",
      paymentStatus: payment.paymentStatus,
      paymentStatusRaw: payment.raw,
      orderStatus: String(r.status),
      createdByStaffEmail: flags.createdByStaffEmail,
      draftOrderId: flags.draftOrderId,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Órdenes de Shopify (Admin API, solo lectura)                        */
/* ------------------------------------------------------------------ */

const SHOPIFY_ORDERS_QUERY = `
  query StaffOrders($first: Int!, $after: String) {
    orders(first: $first, after: $after, sortKey: CREATED_AT, reverse: true) {
      edges {
        node {
          id
          name
          createdAt
          displayFinancialStatus
          displayFulfillmentStatus
          tags
          email
          totalPriceSet { shopMoney { amount currencyCode } }
          customer {
            displayName
            defaultEmailAddress { emailAddress }
          }
          lineItems(first: 25) {
            edges { node { title quantity } }
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

type ShopifyOrdersData = {
  orders: {
    edges: {
      node: {
        id: string;
        name: string;
        createdAt: string;
        displayFinancialStatus: string;
        displayFulfillmentStatus: string | null;
        tags: string[] | null;
        email: string | null;
        totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
        customer: {
          displayName: string | null;
          defaultEmailAddress: { emailAddress: string } | null;
        } | null;
        lineItems: { edges: { node: { title: string; quantity: number } }[] };
      };
    }[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
};

function shopifyPaymentStatus(raw: string): StaffOrderPaymentStatus {
  switch (raw) {
    case "PAID":
      return "paid";
    case "AUTHORIZED":
      return "authorized";
    case "PARTIALLY_PAID":
      return "partially_paid";
    case "REFUNDED":
    case "PARTIALLY_REFUNDED":
      return "refunded";
    case "VOIDED":
    case "EXPIRED":
      return "voided";
    default:
      return "pending";
  }
}

async function listShopifyOrders(
  emailBuyerMap: Map<string, StaffOrderBuyerType>,
): Promise<StaffUnifiedOrder[]> {
  const out: StaffUnifiedOrder[] = [];
  let after: string | null = null;
  for (let page = 0; page < SHOPIFY_MAX_PAGES; page += 1) {
    const data: ShopifyOrdersData = await adminFetch<ShopifyOrdersData>(
      SHOPIFY_ORDERS_QUERY,
      {
        first: SHOPIFY_PAGE_SIZE,
        after,
      },
    );
    for (const edge of data.orders.edges) {
      const n = edge.node;
      const email = (
        n.email ??
        n.customer?.defaultEmailAddress?.emailAddress ??
        ""
      )
        .trim()
        .toLowerCase();
      const tags = n.tags ?? [];
      const buyerType: StaffOrderBuyerType = tags.includes("pago-web-compania")
        ? "business"
        : email
          ? (emailBuyerMap.get(email) ?? "guest")
          : "guest";
      out.push({
        key: `shopify:${n.id}`,
        source: "shopify",
        orderNumber: n.name,
        shopifyOrderId: n.id.split("/").pop() ?? null,
        shopifyAdminUrl: shopifyAdminOrderUrl(n.id),
        buyerType,
        customerName: n.customer?.displayName ?? "",
        customerEmail: email || null,
        createdAt: n.createdAt,
        items: n.lineItems.edges.map((l) => ({
          title: l.node.title,
          quantity: l.node.quantity,
        })),
        total: Number(n.totalPriceSet.shopMoney.amount ?? 0),
        currency: n.totalPriceSet.shopMoney.currencyCode || "USD",
        paymentStatus: shopifyPaymentStatus(n.displayFinancialStatus),
        paymentStatusRaw: n.displayFinancialStatus,
        orderStatus: n.displayFulfillmentStatus,
        createdByStaffEmail: null,
      });
    }
    if (!data.orders.pageInfo.hasNextPage) break;
    after = data.orders.pageInfo.endCursor;
    if (!after) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Enlace orden web (enlace de pago) → orden de Shopify resultante     */
/* ------------------------------------------------------------------ */

const DRAFT_ORDER_LOOKUP_QUERY = `
  query StaffDraftOrder($id: ID!) {
    draftOrder(id: $id) {
      order { id name }
    }
  }
`;

type DraftOrderLookupData = {
  draftOrder: { order: { id: string; name: string } | null } | null;
};

/**
 * Resuelve los borradores de los enlaces de pago del personal a la
 * orden de Shopify que nació de cada uno: la fila web queda enlazada a
 * su orden de Shopify y esa orden no se duplica en la lista.
 */
async function linkWebOrdersToShopify(
  webOrders: WebOrderDraft[],
  shopifyOrders: StaffUnifiedOrder[],
): Promise<void> {
  const withDraft = webOrders.filter((o) => o.draftOrderId);
  if (withDraft.length === 0) return;
  const linkedShopifyNames = new Set<string>();
  for (const order of withDraft.slice(0, 50)) {
    try {
      const data: DraftOrderLookupData = await adminFetch<DraftOrderLookupData>(
        DRAFT_ORDER_LOOKUP_QUERY,
        { id: order.draftOrderId },
      );
      const linked = data.draftOrder?.order;
      if (linked) {
        order.shopifyOrderId = linked.id.split("/").pop() ?? null;
        order.shopifyAdminUrl = shopifyAdminOrderUrl(linked.id);
        order.orderNumber = `${order.orderNumber} · Shopify ${linked.name}`;
        linkedShopifyNames.add(linked.name);
      }
    } catch {
      // Sin resolución para este borrador: la fila web queda sin enlace.
    }
  }
  if (linkedShopifyNames.size > 0) {
    for (let i = shopifyOrders.length - 1; i >= 0; i -= 1) {
      if (linkedShopifyNames.has(shopifyOrders[i].orderNumber)) {
        shopifyOrders.splice(i, 1);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Entrada principal                                                   */
/* ------------------------------------------------------------------ */

export async function listAllStoreOrdersForStaff(input: {
  query?: string;
  buyer?: string;
  payment?: string;
  page?: number;
  pageSize?: number;
}): Promise<StaffOrdersResult> {
  const pageSize = Math.min(Math.max(input.pageSize ?? 25, 1), 50);
  const page = Math.max(input.page ?? 1, 1);

  const emailBuyerMap = await buildEmailBuyerMap();
  const webDrafts = await listWebOrders();

  let shopifyOrders: StaffUnifiedOrder[] = [];
  let shopifyAvailable = true;
  let shopifyError: string | null = null;
  if (!getShopifyAdminConfig()) {
    shopifyAvailable = false;
    shopifyError = "La app de Shopify no está configurada en el servidor.";
  } else {
    try {
      shopifyOrders = await listShopifyOrders(emailBuyerMap);
      await linkWebOrdersToShopify(webDrafts, shopifyOrders);
    } catch (error) {
      shopifyAvailable = false;
      shopifyOrders = [];
      if (error instanceof ShopifyConfigError) {
        shopifyError = "La app de Shopify no está configurada en el servidor.";
      } else if (error instanceof ShopifyAdminError) {
        shopifyError = error.message;
      } else {
        shopifyError = "No se pudieron leer las órdenes de Shopify.";
      }
    }
  }

  const webOrders: StaffUnifiedOrder[] = webDrafts.map(
    ({ draftOrderId: _draftOrderId, ...rest }) => rest,
  );

  let merged = [...shopifyOrders, ...webOrders].sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
  );

  const buyer = input.buyer;
  if (buyer === "business" || buyer === "client" || buyer === "guest") {
    merged = merged.filter((o) => o.buyerType === buyer);
  }
  const payment = input.payment;
  if (
    payment === "paid" ||
    payment === "authorized" ||
    payment === "pending" ||
    payment === "partially_paid" ||
    payment === "refunded" ||
    payment === "voided"
  ) {
    merged = merged.filter((o) => o.paymentStatus === payment);
  }
  const q = (input.query ?? "").trim().toLowerCase();
  if (q.length >= 2) {
    merged = merged.filter((o) => {
      const haystack = [
        o.orderNumber,
        o.customerName,
        o.customerEmail ?? "",
        ...o.items.map((i) => i.title),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  const total = merged.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const start = (safePage - 1) * pageSize;
  return {
    orders: merged.slice(start, start + pageSize),
    total,
    page: safePage,
    pageCount,
    shopifyAvailable,
    shopifyError,
  };
}
