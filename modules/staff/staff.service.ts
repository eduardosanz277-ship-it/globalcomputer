/**
 * Cuenta especial del personal («súper cuenta») — lógica de servidor.
 *
 * Todo lo de este módulo se ejecuta SOLO con sesión del personal ya
 * verificada por la ruta llamante (`ensureStaffUserService`): el rol
 * STAFF vive únicamente en `app_metadata` de Auth, provisionado por
 * administración, y ningún flujo público puede crearlo ni elevarlo.
 *
 * Piezas:
 * - Buscar clientes (empresa o final) por nombre, teléfono o correo.
 * - Ver una cuenta: datos y órdenes recientes (para entrar con contexto).
 * - Compañías pendientes de aprobación (la aprobación sigue siendo de
 *   Jose en el panel admin; aquí se enlaza, no se duplica).
 * - Crear la orden con enlace de pago para el cliente en cuyo nombre
 *   actúa el personal: draft order de Shopify a los precios EXACTOS de
 *   ese cliente + registro de la orden en `store_orders` bajo la cuenta
 *   del cliente, con el enlace guardado en el historial con el mismo
 *   formato que usa el puente de recogida (así el cliente lo ve en su
 *   perfil) y `changed_by` = el empleado (la auditoría).
 * - Auditoría: órdenes creadas por el personal, con empleado, cliente,
 *   fecha y tipo.
 */
import { cartLineUnitPrice } from "@/components/store/cart-line-price";
import { parseAppLocale } from "@/lib/i18n/parse-locale";
import { isShopifyBusinessDraftCheckoutEnabled } from "@/lib/shopify/config";
import type { GcCartItem } from "@/lib/store-cart";
import { SHOPIFY_PAYMENT_LINK_NOTE_PREFIX } from "@/lib/store-order-pickup";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import {
  isStaffAppMetadata,
} from "@/lib/staff-act-as";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import type { SessionUser } from "@/modules/auth/auth.types";
import { storefrontProductDisplayName } from "@/modules/catalog/storefront-product.shared";
import { getStorefrontProductsByIds } from "@/modules/catalog/storefront-products.service";
import { createDraftOrderForBuyer } from "@/modules/commerce/shopify-draft-checkout.service";
import { recordStoreOrderStatusChange } from "@/modules/commerce/store-order-status-history";

export class StaffServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export type StaffClientSummary = {
  id: string;
  email: string;
  fullName: string | null;
  phone: string | null;
  role: "CLIENT" | "BUSINESS";
  businessRegistrationStatus: "pending" | "approved" | "rejected" | null;
  employerIdentificationNumber: string | null;
  createdAt: string | null;
};

type AuthUserLite = { id: string; email: string; isStaff: boolean };

async function listAllAuthUsers(): Promise<AuthUserLite[]> {
  const admin = createSupabaseAdminClient();
  const users: AuthUserLite[] = [];
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw error;
    for (const u of data.users) {
      users.push({
        id: u.id,
        email: u.email ?? "",
        isStaff: isStaffAppMetadata(u.app_metadata),
      });
    }
    if (data.users.length < 200 || page >= 25) break;
    page += 1;
  }
  return users;
}

function toClientSummary(
  row: Record<string, unknown>,
  emailById: Map<string, string>,
): StaffClientSummary | null {
  const role = row.role === "BUSINESS" ? "BUSINESS" : row.role === "CLIENT" ? "CLIENT" : null;
  if (!role) return null;
  const brs = row.business_registration_status;
  return {
    id: String(row.id),
    email: emailById.get(String(row.id)) ?? "",
    fullName: typeof row.full_name === "string" ? row.full_name : null,
    phone: typeof row.phone === "string" ? row.phone : null,
    role,
    businessRegistrationStatus:
      brs === "pending" || brs === "approved" || brs === "rejected"
        ? brs
        : null,
    employerIdentificationNumber:
      typeof row.employer_identification_number === "string"
        ? row.employer_identification_number
        : null,
    createdAt: typeof row.created_at === "string" ? row.created_at : null,
  };
}

const PROFILE_SELECT =
  "id, full_name, phone, role, business_registration_status, employer_identification_number, created_at";

export type StaffAccountKind = "CLIENT" | "BUSINESS";

/** Buscar clientes por nombre, teléfono, correo o EIN (uso del personal). */
export async function searchStaffClients(
  rawQuery: string,
  kind?: StaffAccountKind,
): Promise<StaffClientSummary[]> {
  const query = rawQuery.trim().toLowerCase();
  if (query.length < 2) return [];
  const admin = createSupabaseAdminClient();
  const profilesQuery = admin
    .from("profiles")
    .select(PROFILE_SELECT)
    .order("created_at", { ascending: false })
    .limit(2000);
  const [profilesRes, authUsers] = await Promise.all([
    kind
      ? profilesQuery.eq("role", kind)
      : profilesQuery.in("role", ["CLIENT", "BUSINESS"]),
    listAllAuthUsers(),
  ]);
  if (profilesRes.error) throw profilesRes.error;
  const emailById = new Map(authUsers.map((u) => [u.id, u.email]));

  const results: StaffClientSummary[] = [];
  for (const row of profilesRes.data ?? []) {
    const summary = toClientSummary(row as Record<string, unknown>, emailById);
    if (!summary) continue;
    const haystack = [
      summary.fullName ?? "",
      summary.email,
      summary.phone ?? "",
      summary.employerIdentificationNumber ?? "",
    ]
      .join(" ")
      .toLowerCase();
    if (haystack.includes(query)) {
      results.push(summary);
      if (results.length >= 25) break;
    }
  }
  return results;
}

/**
 * Directorio de cuentas: las cuentas de compañía y de cliente final más
 * recientes, sin necesidad de buscar. Es la lista que la consola muestra
 * al abrir la sección «Cuentas».
 */
export async function listStaffAccounts(
  limit = 30,
  kind?: StaffAccountKind,
): Promise<StaffClientSummary[]> {
  const admin = createSupabaseAdminClient();
  const profilesQuery = admin
    .from("profiles")
    .select(PROFILE_SELECT)
    .order("created_at", { ascending: false })
    .limit(limit);
  const [profilesRes, authUsers] = await Promise.all([
    kind
      ? profilesQuery.eq("role", kind)
      : profilesQuery.in("role", ["CLIENT", "BUSINESS"]),
    listAllAuthUsers(),
  ]);
  if (profilesRes.error) throw profilesRes.error;
  const emailById = new Map(authUsers.map((u) => [u.id, u.email]));
  const out: StaffClientSummary[] = [];
  for (const row of profilesRes.data ?? []) {
    const summary = toClientSummary(row as Record<string, unknown>, emailById);
    if (summary) out.push(summary);
  }
  return out;
}

/** Valida que una cuenta pueda ser destino del modo «actuar por». */
export async function assertActAsTarget(
  userId: string,
): Promise<StaffClientSummary> {
  const admin = createSupabaseAdminClient();
  const { data: profile, error } = await admin
    .from("profiles")
    .select(PROFILE_SELECT)
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!profile || (profile.role !== "CLIENT" && profile.role !== "BUSINESS")) {
    throw new StaffServiceError("Esa cuenta no es de un cliente.", 404);
  }
  const { data: authRes } = await admin.auth.admin.getUserById(userId);
  if (authRes?.user && isStaffAppMetadata(authRes.user.app_metadata)) {
    // La cuenta de un miembro del personal no es destino válido.
    throw new StaffServiceError("Esa cuenta no es de un cliente.", 404);
  }
  const emailById = new Map([[userId, authRes?.user?.email ?? ""]]);
  const summary = toClientSummary(profile as Record<string, unknown>, emailById);
  if (!summary) throw new StaffServiceError("Esa cuenta no es de un cliente.", 404);
  return summary;
}

export type StaffClientDetail = {
  client: StaffClientSummary;
  recentOrders: {
    id: string;
    orderNumber: string;
    status: string;
    total: number;
    createdAt: string;
  }[];
};

/** Datos de una cuenta y sus órdenes recientes (contexto antes de entrar). */
export async function getStaffClientDetail(
  userId: string,
): Promise<StaffClientDetail> {
  const client = await assertActAsTarget(userId);
  const admin = createSupabaseAdminClient();
  const { data: orders, error } = await admin
    .from("store_orders")
    .select("id, order_number, status, total_amount, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(6);
  if (error) throw error;
  return {
    client,
    recentOrders: (orders ?? []).map((o) => ({
      id: String(o.id),
      orderNumber: String(o.order_number ?? o.id),
      status: String(o.status),
      total: Number(o.total_amount ?? 0),
      createdAt: String(o.created_at),
    })),
  };
}

/** Compañías que esperan la aprobación manual de Jose. */
export async function listPendingBusinessAccounts(): Promise<StaffClientSummary[]> {
  const admin = createSupabaseAdminClient();
  const [profilesRes, authUsers] = await Promise.all([
    admin
      .from("profiles")
      .select(PROFILE_SELECT)
      .eq("role", "BUSINESS")
      .or("business_registration_status.eq.pending,business_registration_status.is.null")
      .order("created_at", { ascending: false })
      .limit(200),
    listAllAuthUsers(),
  ]);
  if (profilesRes.error) throw profilesRes.error;
  const emailById = new Map(authUsers.map((u) => [u.id, u.email]));
  const out: StaffClientSummary[] = [];
  for (const row of profilesRes.data ?? []) {
    const summary = toClientSummary(row as Record<string, unknown>, emailById);
    if (summary) out.push(summary);
  }
  return out;
}

export type StaffCreatedOrder = {
  orderId: string;
  orderNumber: string;
  clientName: string;
  clientEmail: string;
  status: string;
  total: number;
  createdAt: string;
  staffName: string | null;
  staffEmail: string | null;
  kind: "pickup" | "payment_link" | "order";
};

/**
 * Auditoría de la súper cuenta: las órdenes cuya fila de creación del
 * historial lleva `changed_by` = un miembro del personal.
 */
export async function listStaffCreatedOrders(): Promise<StaffCreatedOrder[]> {
  const admin = createSupabaseAdminClient();
  const authUsers = await listAllAuthUsers();
  const staff = authUsers.filter((u) => u.isStaff);
  if (staff.length === 0) return [];
  const staffIds = staff.map((u) => u.id);
  const staffEmailById = new Map(staff.map((u) => [u.id, u.email]));

  const { data: history, error: historyError } = await admin
    .from("store_order_status_history")
    .select("store_order_id, changed_by, created_at")
    .in("changed_by", staffIds)
    .order("created_at", { ascending: false })
    .limit(100);
  if (historyError) throw historyError;
  if (!history || history.length === 0) return [];

  const orderIds = [...new Set(history.map((h) => String(h.store_order_id)))];
  const staffByOrder = new Map<string, string>();
  for (const h of history) {
    const oid = String(h.store_order_id);
    if (!staffByOrder.has(oid) && h.changed_by) {
      staffByOrder.set(oid, String(h.changed_by));
    }
  }

  const [{ data: orders, error: ordersError }, { data: allNotes }, { data: staffProfiles }] =
    await Promise.all([
      admin
        .from("store_orders")
        .select("id, order_number, customer_name, customer_email, status, total_amount, created_at")
        .in("id", orderIds),
      admin
        .from("store_order_status_history")
        .select("store_order_id, note")
        .in("store_order_id", orderIds),
      admin.from("profiles").select("id, full_name").in("id", staffIds),
    ]);
  if (ordersError) throw ordersError;

  const staffNameById = new Map(
    (staffProfiles ?? []).map((p) => [String(p.id), (p.full_name as string) ?? null]),
  );
  const kindByOrder = new Map<string, StaffCreatedOrder["kind"]>();
  for (const row of allNotes ?? []) {
    const oid = String(row.store_order_id);
    const note = typeof row.note === "string" ? row.note : "";
    if (note === "pickup_order") kindByOrder.set(oid, "pickup");
    else if (note.startsWith(SHOPIFY_PAYMENT_LINK_NOTE_PREFIX) && kindByOrder.get(oid) !== "pickup") {
      kindByOrder.set(oid, "payment_link");
    }
  }

  const orderById = new Map((orders ?? []).map((o) => [String(o.id), o]));
  const out: StaffCreatedOrder[] = [];
  for (const oid of orderIds) {
    const order = orderById.get(oid);
    if (!order) continue;
    const staffId = staffByOrder.get(oid) ?? "";
    out.push({
      orderId: oid,
      orderNumber: String(order.order_number ?? oid),
      clientName: String(order.customer_name ?? ""),
      clientEmail: String(order.customer_email ?? ""),
      status: String(order.status),
      total: Number(order.total_amount ?? 0),
      createdAt: String(order.created_at),
      staffName: staffNameById.get(staffId) ?? null,
      staffEmail: staffEmailById.get(staffId) ?? null,
      kind: kindByOrder.get(oid) ?? "order",
    });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return out;
}

function roundUsd(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Orden con enlace de pago creada por el personal para el cliente en
 * cuyo nombre actúa: draft order de Shopify a los precios exactos del
 * cliente (compañía aprobada o público) + la orden registrada en su
 * cuenta con el enlace en el historial. El mismo borrador sirve para
 * cobrar por teléfono desde la pantalla de pago de Shopify.
 */
export async function createStaffPaymentLinkOrder(input: {
  client: SessionUser;
  staffId: string;
  items: GcCartItem[];
  locale?: string | null;
}): Promise<{ orderId: string; orderNumber: string; invoiceUrl: string; total: number }> {
  const { client, staffId } = input;
  const locale = parseAppLocale(input.locale);

  if (
    client.role === "BUSINESS" &&
    client.businessRegistrationStatus !== "approved"
  ) {
    throw new StaffServiceError(
      "Esta compañía aún no está aprobada: todavía no puede recibir órdenes con precios de compañía.",
      403,
    );
  }
  if (!isShopifyBusinessDraftCheckoutEnabled()) {
    throw new StaffServiceError(
      "La vía de pago con Shopify no está activa en este momento.",
      503,
    );
  }

  const tier = resolveStorefrontPriceTier(client.role);
  const draft = await createDraftOrderForBuyer({
    buyerEmail: client.email,
    tier,
    items: input.items,
    locale,
    note:
      locale === "en"
        ? "Order created by store staff"
        : "Orden creada por el personal de la tienda",
    tags: ["orden-personal-tienda"],
  });

  const productIds = [...new Set(input.items.map((i) => i.productId))];
  const products = await getStorefrontProductsByIds(productIds);
  const productsById = Object.fromEntries(products.map((p) => [p.id, p]));

  const supabase = createSupabaseAdminClient();
  const { data: order, error: orderError } = await supabase
    .from("store_orders")
    .insert({
      user_id: client.id,
      customer_name: client.fullName?.trim() || "Cliente",
      customer_email: client.email.trim().toLowerCase(),
      stripe_session_id: null,
      status: "pending",
      locale,
      total_amount: draft.total,
      amount_subtotal: draft.subtotal,
      amount_tax: 0,
      amount_shipping: draft.shippingTotal,
      amount_discount: draft.discountUsd,
      amount_shipping_base: draft.shippingTotal,
      amount_shipping_surcharge: 0,
      shipping_method: "manual",
      stripe_amount_total: 0,
      stripe_payment_status: null,
      stripe_payment_intent: null,
    })
    .select("id, order_number")
    .maybeSingle();

  if (orderError || !order) {
    console.error("[staff] payment link order insert", orderError);
    throw new StaffServiceError("No se pudo registrar la orden del cliente.", 500);
  }

  const itemRows = input.items.map((item) => {
    const product = productsById[item.productId];
    const unitPrice = product
      ? roundUsd(cartLineUnitPrice(product, tier, item.variantSku))
      : 0;
    return {
      store_order_id: order.id,
      product_id: item.productId,
      product_name: product
        ? storefrontProductDisplayName(product, locale)
        : item.productId,
      product_sku: product?.sku?.trim() || null,
      quantity: item.qty,
      unit_price: unitPrice,
      total_price: roundUsd(unitPrice * item.qty),
    };
  });
  const { error: itemsError } = await supabase
    .from("store_order_items")
    .insert(itemRows);
  if (itemsError) {
    console.error("[staff] payment link order items", itemsError);
    throw new StaffServiceError("No se pudieron guardar las líneas de la orden.", 500);
  }

  await recordStoreOrderStatusChange({
    orderId: order.id,
    status: "pending",
    previousStatus: null,
    changedBy: staffId,
    note: `${SHOPIFY_PAYMENT_LINK_NOTE_PREFIX}${JSON.stringify({
      d: draft.draftOrderId,
      u: draft.invoiceUrl,
    })}`,
    supabase,
  });

  return {
    orderId: String(order.id),
    orderNumber: String(order.order_number ?? order.id),
    invoiceUrl: draft.invoiceUrl,
    total: draft.total,
  };
}
