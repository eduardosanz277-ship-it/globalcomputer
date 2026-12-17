"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { resolveClientLocale } from "@/lib/i18n/client-locale";
import {
  Building2,
  ClipboardList,
  Loader2,
  LogIn,
  Search,
  ShoppingBag,
  UserPlus,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type ClientSummary = {
  id: string;
  email: string;
  fullName: string | null;
  phone: string | null;
  role: "CLIENT" | "BUSINESS";
  businessRegistrationStatus: "pending" | "approved" | "rejected" | null;
  employerIdentificationNumber: string | null;
  createdAt: string | null;
};

type ClientDetail = {
  client: ClientSummary;
  recentOrders: {
    id: string;
    orderNumber: string;
    status: string;
    total: number;
    createdAt: string;
  }[];
};

type StaffOrder = {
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

type UnifiedOrder = {
  key: string;
  source: "shopify" | "web";
  orderNumber: string;
  shopifyOrderId: string | null;
  shopifyAdminUrl: string | null;
  buyerType: "business" | "client" | "guest";
  customerName: string;
  customerEmail: string | null;
  createdAt: string;
  items: { title: string; quantity: number }[];
  total: number;
  currency: string;
  paymentStatus:
    | "paid"
    | "authorized"
    | "pending"
    | "partially_paid"
    | "refunded"
    | "voided";
  paymentStatusRaw: string;
  orderStatus: string | null;
  createdByStaffEmail: string | null;
};

type OrdersResult = {
  orders: UnifiedOrder[];
  total: number;
  page: number;
  pageCount: number;
  shopifyAvailable: boolean;
  shopifyError: string | null;
};

const TEXTS = {
  es: {
    businessAccountsTitle: "Cuentas de compañías",
    businessAccountsHint: "Las compañías con cuenta en la tienda, con su estado. Busca por nombre de la empresa, teléfono, correo o EIN. Al entrar a su cuenta quedas dentro de la cuenta completa, con sus precios de compañía, y desde ahí montas su orden.",
    personalAccountsTitle: "Cuentas personales",
    personalAccountsHint: "Los clientes finales con cuenta en la tienda. Busca por nombre, teléfono o correo. Al entrar a su cuenta quedas dentro de la cuenta completa, con sus precios, y desde ahí montas su orden.",
    searchPlaceholderBusiness: "Nombre de la empresa, teléfono, correo o EIN",
    searchPlaceholderPersonal: "Nombre, teléfono o correo del cliente",
    recentAccounts: "Cuentas recientes",
    searchResults: "Resultados de la búsqueda",
    emptyBusinessAccounts:
      "Todavía no hay cuentas de compañías registradas. Cuando una compañía se registre o la crees abajo, aparece aquí.",
    emptyPersonalAccounts:
      "Todavía no hay cuentas personales registradas. Cuando un cliente se registre o lo crees abajo, aparece aquí.",
    searchButton: "Buscar",
    searching: "Buscando…",
    noResults: "Sin resultados para esa búsqueda.",
    enter: "Entrar a su cuenta",
    entering: "Entrando…",
    viewOrders: "Ver sus órdenes",
    hideOrders: "Ocultar",
    recentOrders: "Órdenes recientes de esta cuenta",
    noOrders: "Esta cuenta aún no tiene órdenes.",
    client: "Cliente final",
    business: "Compañía",
    approved: "aprobada",
    pendingStatus: "pendiente de aprobación",
    rejected: "rechazada",
    createTitle: "Crear una cuenta nueva",
    createHint: "Para el cliente que llama o está en el mostrador. La de cliente final queda activa al momento, sin contraseña: entra después con el código que el login manda a su correo. La de compañía queda pendiente de la aprobación de Global Computers USA.",
    tabClient: "Cliente final",
    tabBusiness: "Compañía",
    fullName: "Nombre completo",
    businessName: "Nombre del negocio",
    email: "Correo electrónico",
    phone: "Teléfono",
    ein: "EIN",
    createButton: "Crear cuenta",
    creating: "Creando…",
    createdClient: "Cuenta creada y activa. El cliente entra cuando quiera con el código a su correo.",
    existsClient: "Ese correo ya tenía una cuenta: no se creó ni se cambió nada.",
    createdBusiness: "Cuenta de compañía creada. Queda pendiente de la aprobación de Global Computers USA, sin precios de compañía hasta entonces.",
    pendingTitle: "Compañías pendientes de aprobación",
    pendingHint: "La aprobación la da Global Computers USA. Aquí ves los datos de cada solicitud; la verificación pública de la empresa llega con el aviso de la vigilancia.",
    pendingEmpty: "No hay compañías esperando aprobación.",
    reviewInAdmin: "Revisar y aprobar en el panel",
    requestedOn: "Solicitada el",
    auditTitle: "Órdenes creadas por el personal",
    auditHint: "Cada orden que el personal monta por un cliente, con el empleado que la creó.",
    auditEmpty: "Todavía no hay órdenes creadas por el personal.",
    kindPickup: "Recogida en tienda",
    kindLink: "Enlace de pago",
    kindOrder: "Orden",
    byStaff: "Creada por",
    forClient: "Para",
    allOrdersTitle: "Todas las órdenes de la tienda",
    allOrdersHint: "Cada orden puesta en la tienda: compañías, clientes finales con cuenta y clientes sin cuenta (invitados de Shopify). Solo lectura: la captura del cobro se hace en Shopify.",
    allOrdersSearchPlaceholder: "Buscar por orden, cliente, correo o producto",
    allOrdersSearchButton: "Buscar",
    buyerAll: "Todo comprador",
    buyerBusiness: "Compañías",
    buyerClient: "Clientes finales",
    buyerGuest: "Sin cuenta (invitado)",
    payAll: "Todo pago",
    payPaid: "Pagadas",
    payAuthorized: "Retenidas por capturar",
    payPending: "Pendientes de pago",
    payPartiallyPaid: "Pago parcial",
    payRefunded: "Reembolsadas",
    payVoided: "Anuladas",
    payAuthorizedShort: "Retenido · por capturar",
    payPendingShort: "Pendiente de pago",
    payPartiallyPaidShort: "Pago parcial",
    payRefundedShort: "Reembolsada",
    payVoidedShort: "Anulada",
    payPaidShort: "Pagada",
    sourceShopify: "Shopify",
    sourceWeb: "Web",
    viewInShopify: "Ver en Shopify",
    allOrdersEmpty: "No hay órdenes con esos criterios.",
    allOrdersLoading: "Cargando órdenes…",
    shopifyUnavailable: "Las órdenes de Shopify no se pudieron cargar en esta visita, así que solo ves las registradas en la web.",
    pageOf: "Página",
    ofPages: "de",
    ordersCount: "órdenes",
    prevPage: "Anterior",
    nextPage: "Siguiente",
    mountedBy: "Montada por",
    genericError: "Algo falló. Inténtalo de nuevo.",
  },
  en: {
    businessAccountsTitle: "Business accounts",
    businessAccountsHint: "Businesses with an account in the store, with their status. Search by business name, phone, email or EIN. Entering their account puts you inside the full account, with their business prices, and from there you build their order.",
    personalAccountsTitle: "Personal accounts",
    personalAccountsHint: "End customers with an account in the store. Search by name, phone or email. Entering their account puts you inside the full account, with their prices, and from there you build their order.",
    searchPlaceholderBusiness: "Business name, phone, email or EIN",
    searchPlaceholderPersonal: "Client name, phone or email",
    recentAccounts: "Recent accounts",
    searchResults: "Search results",
    emptyBusinessAccounts:
      "No business accounts registered yet. When a business signs up or you create one below, it shows up here.",
    emptyPersonalAccounts:
      "No personal accounts registered yet. When a customer signs up or you create one below, it shows up here.",
    searchButton: "Search",
    searching: "Searching…",
    noResults: "No results for that search.",
    enter: "Enter their account",
    entering: "Entering…",
    viewOrders: "See their orders",
    hideOrders: "Hide",
    recentOrders: "Recent orders in this account",
    noOrders: "This account has no orders yet.",
    client: "End customer",
    business: "Business",
    approved: "approved",
    pendingStatus: "pending approval",
    rejected: "rejected",
    createTitle: "Create a new account",
    createHint: "For the client on the phone or at the counter. End-customer accounts are active right away, with no password: they sign in later with the code the login emails them. Business accounts stay pending approval by Global Computers USA.",
    tabClient: "End customer",
    tabBusiness: "Business",
    fullName: "Full name",
    businessName: "Business name",
    email: "Email",
    phone: "Phone",
    ein: "EIN",
    createButton: "Create account",
    creating: "Creating…",
    createdClient: "Account created and active. The client signs in any time with the code emailed to them.",
    existsClient: "That email already had an account: nothing was created or changed.",
    createdBusiness: "Business account created. It stays pending approval by Global Computers USA, with no business prices until then.",
    pendingTitle: "Business accounts pending approval",
    pendingHint: "Global Computers USA gives the approval. Here you see each request's data; the public verification of the business arrives with the watch alert.",
    pendingEmpty: "No business accounts are waiting for approval.",
    reviewInAdmin: "Review and approve in the admin panel",
    requestedOn: "Requested on",
    auditTitle: "Orders created by staff",
    auditHint: "Every order staff builds for a client, with the employee who created it.",
    auditEmpty: "No staff-created orders yet.",
    kindPickup: "Store pickup",
    kindLink: "Payment link",
    kindOrder: "Order",
    byStaff: "Created by",
    forClient: "For",
    allOrdersTitle: "Every order in the store",
    allOrdersHint: "Every order placed in the store: businesses, end customers with an account and guests with no account (Shopify guests). Read-only: payment capture happens in Shopify.",
    allOrdersSearchPlaceholder: "Search by order, customer, email or product",
    allOrdersSearchButton: "Search",
    buyerAll: "All buyers",
    buyerBusiness: "Businesses",
    buyerClient: "End customers",
    buyerGuest: "No account (guest)",
    payAll: "All payments",
    payPaid: "Paid",
    payAuthorized: "Authorized, awaiting capture",
    payPending: "Payment pending",
    payPartiallyPaid: "Partially paid",
    payRefunded: "Refunded",
    payVoided: "Voided",
    payAuthorizedShort: "Authorized · to capture",
    payPendingShort: "Payment pending",
    payPartiallyPaidShort: "Partially paid",
    payRefundedShort: "Refunded",
    payVoidedShort: "Voided",
    payPaidShort: "Paid",
    sourceShopify: "Shopify",
    sourceWeb: "Web",
    viewInShopify: "View in Shopify",
    allOrdersEmpty: "No orders match those criteria.",
    allOrdersLoading: "Loading orders…",
    shopifyUnavailable: "Shopify orders could not be loaded on this visit, so you only see the orders recorded on the web.",
    pageOf: "Page",
    ofPages: "of",
    ordersCount: "orders",
    prevPage: "Previous",
    nextPage: "Next",
    mountedBy: "Built by",
    genericError: "Something went wrong. Please try again.",
  },
} as const;

function formatDate(iso: string | null, locale: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(locale === "en" ? "en-US" : "es-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatUsd(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function formatDateTime(iso: string | null, locale: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(locale === "en" ? "en-US" : "es-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}


/**
 * Sección de cuentas por tipo (compañías o personales): directorio con
 * las cuentas más recientes al abrir y buscador propio. Desde cada
 * cuenta se ven sus órdenes y se ENTRA a la cuenta completa con el
 * mecanismo «actuar por» de siempre: el personal queda dentro de la
 * cuenta entera (su panel, pedidos, direcciones y datos, con sus
 * precios) y montar la orden es una acción más dentro de ella.
 */
function StaffAccountsSection({ kind }: { kind: "business" | "personal" }) {
  const { locale } = useI18n();
  const t = TEXTS[locale === "en" ? "en" : "es"];
  const router = useRouter();
  const roleParam = kind === "business" ? "business" : "client";

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<ClientSummary[] | null>(null);
  const [directory, setDirectory] = useState<ClientSummary[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState<string | null>(null);

  // Directorio al abrir: las cuentas más recientes de este tipo, sin
  // tener que buscar primero. La búsqueda reemplaza la lista. Se
  // recarga cuando la propia consola crea una cuenta (evento
  // `staff-accounts-changed`), para que la cuenta nueva aparezca sin
  // recargar la página.
  const loadDirectory = useCallback(async () => {
    try {
      const res = await fetch(`/api/staff/clients?role=${roleParam}`);
      if (res.ok) {
        const data = (await res.json()) as { clients?: ClientSummary[] };
        setDirectory(data.clients ?? []);
      }
    } catch {
      // El directorio se reintenta en la próxima visita.
    }
  }, [roleParam]);

  useEffect(() => {
    void loadDirectory();
    const onChanged = () => void loadDirectory();
    window.addEventListener("staff-accounts-changed", onChanged);
    return () => window.removeEventListener("staff-accounts-changed", onChanged);
  }, [loadDirectory]);

  async function runSearch() {
    if (searching || query.trim().length < 2) return;
    setSearching(true);
    setSearchError(null);
    setDetail(null);
    try {
      const res = await fetch(
        `/api/staff/clients?role=${roleParam}&q=${encodeURIComponent(query.trim())}`,
      );
      const data = (await res.json()) as {
        clients?: ClientSummary[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? t.genericError);
      setResults(data.clients ?? []);
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : t.genericError);
      setResults([]);
    } finally {
      setSearching(false);
    }
  }

  async function toggleDetail(client: ClientSummary) {
    if (detail?.client.id === client.id) {
      setDetail(null);
      return;
    }
    setDetailLoading(client.id);
    try {
      const res = await fetch(`/api/staff/clients?id=${client.id}`);
      const data = (await res.json()) as ClientDetail & { error?: string };
      if (!res.ok) throw new Error(data.error ?? t.genericError);
      setDetail(data);
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(null);
    }
  }

  async function enterAccount(client: ClientSummary) {
    if (enteringId) return;
    setEnteringId(client.id);
    try {
      const res = await fetch("/api/staff/act-as", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: client.id }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error ?? t.genericError);
      }
      router.push("/");
      router.refresh();
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : t.genericError);
      setEnteringId(null);
    }
  }

  function roleBadge(c: ClientSummary): string {
    if (c.role === "CLIENT") return t.client;
    const status =
      c.businessRegistrationStatus === "approved"
        ? t.approved
        : c.businessRegistrationStatus === "rejected"
          ? t.rejected
          : t.pendingStatus;
    return `${t.business} · ${status}`;
  }

  const inputClass =
    "w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/25";
  const sectionClass =
    "rounded-2xl border border-border bg-card px-4 py-5 shadow-sm sm:px-6";
  const sectionTitle =
    "flex items-center gap-2 text-lg font-bold text-foreground";
  const accounts = results ?? directory ?? [];

  return (
    <section className={sectionClass}>
      <h2 className={sectionTitle}>
        {kind === "business" ? (
          <Building2 className="h-5 w-5 text-primary" aria-hidden />
        ) : (
          <Users className="h-5 w-5 text-primary" aria-hidden />
        )}
        {kind === "business" ? t.businessAccountsTitle : t.personalAccountsTitle}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        {kind === "business" ? t.businessAccountsHint : t.personalAccountsHint}
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim() === "") setResults(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void runSearch();
          }}
          placeholder={
            kind === "business"
              ? t.searchPlaceholderBusiness
              : t.searchPlaceholderPersonal
          }
          className={inputClass}
          type="search"
        />
        <button
          type="button"
          onClick={() => void runSearch()}
          disabled={searching || query.trim().length < 2}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
        >
          {searching ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Search className="h-4 w-4" aria-hidden />
          )}
          {searching ? t.searching : t.searchButton}
        </button>
      </div>
      {searchError ? (
        <p className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
          {searchError}
        </p>
      ) : null}
      {results !== null && results.length === 0 && !searchError ? (
        <p className="mt-3 text-sm text-muted-foreground">{t.noResults}</p>
      ) : null}
      {results === null && directory !== null && accounts.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {kind === "business"
            ? t.emptyBusinessAccounts
            : t.emptyPersonalAccounts}
        </p>
      ) : null}
      {accounts.length > 0 ? (
        <p className="mt-4 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
          {results !== null ? t.searchResults : t.recentAccounts}
        </p>
      ) : null}
      <div className="mt-3 flex flex-col gap-2">
        {accounts.map((c) => (
          <div
            key={c.id}
            className="rounded-xl border border-border bg-background px-4 py-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">
                  {c.fullName || c.email}
                </p>
                <p className="truncate text-[13px] text-muted-foreground">
                  {c.email}
                  {c.phone ? ` · ${c.phone}` : ""}
                </p>
                <p className="mt-0.5 text-[12px] font-medium text-primary">
                  {roleBadge(c)}
                  {c.employerIdentificationNumber
                    ? ` · EIN ${c.employerIdentificationNumber}`
                    : ""}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => void toggleDetail(c)}
                  className="rounded-lg border border-border px-3 py-2 text-[13px] font-semibold text-foreground transition hover:bg-muted/60"
                >
                  {detail?.client.id === c.id ? t.hideOrders : t.viewOrders}
                </button>
                <button
                  type="button"
                  onClick={() => void enterAccount(c)}
                  disabled={enteringId !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[13px] font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
                >
                  {enteringId === c.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <LogIn className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {enteringId === c.id ? t.entering : t.enter}
                </button>
              </div>
            </div>
            {detailLoading === c.id ? (
              <p className="mt-2 text-[13px] text-muted-foreground">…</p>
            ) : null}
            {detail?.client.id === c.id ? (
              <div className="mt-3 border-t border-border pt-3">
                <p className="text-[13px] font-semibold text-foreground">
                  {t.recentOrders}
                </p>
                {detail.recentOrders.length === 0 ? (
                  <p className="mt-1 text-[13px] text-muted-foreground">{t.noOrders}</p>
                ) : (
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {detail.recentOrders.map((o) => (
                      <li
                        key={o.id}
                        className="flex flex-wrap justify-between gap-x-3 text-[13px] text-muted-foreground"
                      >
                        <span>
                          #{o.orderNumber} · {o.status} ·{" "}
                          {formatDate(o.createdAt, locale)}
                        </span>
                        <span className="font-semibold text-foreground">
                          {formatUsd(o.total)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

export function StaffConsole() {
  const { locale } = useI18n();
  const t = TEXTS[locale === "en" ? "en" : "es"];

  const [pending, setPending] = useState<ClientSummary[]>([]);
  const [audit, setAudit] = useState<StaffOrder[]>([]);

  const [ordersData, setOrdersData] = useState<OrdersResult | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersQuery, setOrdersQuery] = useState("");
  const [buyerFilter, setBuyerFilter] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("all");

  const loadOrders = useCallback(
    async (page: number, q: string, buyer: string, payment: string) => {
      setOrdersLoading(true);
      try {
        const params = new URLSearchParams({ page: String(page) });
        if (q.trim().length >= 2) params.set("q", q.trim());
        if (buyer !== "all") params.set("buyer", buyer);
        if (payment !== "all") params.set("payment", payment);
        const res = await fetch(`/api/staff/all-orders?${params.toString()}`);
        if (res.ok) {
          setOrdersData((await res.json()) as OrdersResult);
        }
      } catch {
        // Se reintenta en la próxima visita o al cambiar de página.
      } finally {
        setOrdersLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadOrders(1, "", "all", "all");
  }, [loadOrders]);

  const [tab, setTab] = useState<"client" | "business">("client");
  const [form, setForm] = useState({ name: "", email: "", phone: "", ein: "" });
  const [creating, setCreating] = useState(false);
  const [createMsg, setCreateMsg] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadLists = useCallback(async () => {
    try {
      const [p, o] = await Promise.all([
        fetch("/api/staff/business").then((r) => (r.ok ? r.json() : null)),
        fetch("/api/staff/orders").then((r) => (r.ok ? r.json() : null)),
      ]);
      if (p?.pending) setPending(p.pending as ClientSummary[]);
      if (o?.orders) setAudit(o.orders as StaffOrder[]);
    } catch {
      // Las listas se reintentan en la próxima visita.
    }
  }, []);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  async function createAccount() {
    if (creating) return;
    setCreating(true);
    setCreateMsg(null);
    setCreateError(null);
    try {
      if (tab === "client") {
        const res = await fetch("/api/staff/clients", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName: form.name,
            email: form.email,
            phone: form.phone,
            locale: resolveClientLocale(locale),
          }),
        });
        const data = (await res.json()) as {
          status?: string;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error ?? t.genericError);
        setCreateMsg(data.status === "exists" ? t.existsClient : t.createdClient);
      } else {
        const res = await fetch("/api/staff/business", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            businessName: form.name,
            email: form.email,
            phone: form.phone,
            employerIdentificationNumber: form.ein,
            locale: resolveClientLocale(locale),
          }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? t.genericError);
        setCreateMsg(t.createdBusiness);
        void loadLists();
      }
      // Las secciones de cuentas recargan su directorio con la cuenta nueva.
      window.dispatchEvent(new Event("staff-accounts-changed"));
      setForm({ name: "", email: "", phone: "", ein: "" });
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : t.genericError);
    } finally {
      setCreating(false);
    }
  }

  function buyerLabel(o: UnifiedOrder): string {
    if (o.buyerType === "business") return t.buyerBusiness;
    if (o.buyerType === "client") return t.buyerClient;
    return t.buyerGuest;
  }

  function paymentLabel(o: UnifiedOrder): string {
    switch (o.paymentStatus) {
      case "paid":
        return t.payPaidShort;
      case "authorized":
        return t.payAuthorizedShort;
      case "partially_paid":
        return t.payPartiallyPaidShort;
      case "refunded":
        return t.payRefundedShort;
      case "voided":
        return t.payVoidedShort;
      default:
        return t.payPendingShort;
    }
  }

  const inputClass =
    "w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/25";
  const sectionClass =
    "rounded-2xl border border-border bg-card px-4 py-5 shadow-sm sm:px-6";
  const sectionTitle =
    "flex items-center gap-2 text-lg font-bold text-foreground";

  return (
    <div className="flex flex-col gap-5">
      {/* Cuentas por tipo: compañías y personales */}
      <StaffAccountsSection kind="business" />
      <StaffAccountsSection kind="personal" />

      {/* Todas las órdenes de la tienda */}
      <section className={sectionClass}>
        <h2 className={sectionTitle}>
          <ShoppingBag className="h-5 w-5 text-primary" aria-hidden />
          {t.allOrdersTitle}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t.allOrdersHint}</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            value={ordersQuery}
            onChange={(e) => setOrdersQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                void loadOrders(1, ordersQuery, buyerFilter, paymentFilter);
              }
            }}
            placeholder={t.allOrdersSearchPlaceholder}
            className={inputClass}
            type="search"
          />
          <button
            type="button"
            onClick={() => void loadOrders(1, ordersQuery, buyerFilter, paymentFilter)}
            disabled={ordersLoading}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
          >
            {ordersLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Search className="h-4 w-4" aria-hidden />
            )}
            {t.allOrdersSearchButton}
          </button>
        </div>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <select
            value={buyerFilter}
            onChange={(e) => {
              setBuyerFilter(e.target.value);
              void loadOrders(1, ordersQuery, e.target.value, paymentFilter);
            }}
            className={inputClass}
            aria-label={t.buyerAll}
          >
            <option value="all">{t.buyerAll}</option>
            <option value="business">{t.buyerBusiness}</option>
            <option value="client">{t.buyerClient}</option>
            <option value="guest">{t.buyerGuest}</option>
          </select>
          <select
            value={paymentFilter}
            onChange={(e) => {
              setPaymentFilter(e.target.value);
              void loadOrders(1, ordersQuery, buyerFilter, e.target.value);
            }}
            className={inputClass}
            aria-label={t.payAll}
          >
            <option value="all">{t.payAll}</option>
            <option value="paid">{t.payPaid}</option>
            <option value="authorized">{t.payAuthorized}</option>
            <option value="pending">{t.payPending}</option>
            <option value="partially_paid">{t.payPartiallyPaid}</option>
            <option value="refunded">{t.payRefunded}</option>
            <option value="voided">{t.payVoided}</option>
          </select>
        </div>
        {ordersData && !ordersData.shopifyAvailable ? (
          <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-sm font-medium text-amber-700 dark:text-amber-400">
            {t.shopifyUnavailable}
            {ordersData.shopifyError ? ` ${ordersData.shopifyError}` : ""}
          </p>
        ) : null}
        {ordersLoading && !ordersData ? (
          <p className="mt-3 text-sm text-muted-foreground">{t.allOrdersLoading}</p>
        ) : null}
        {ordersData && ordersData.orders.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">{t.allOrdersEmpty}</p>
        ) : null}
        {ordersData && ordersData.orders.length > 0 ? (
          <>
            <div className="mt-3 flex flex-col gap-2">
              {ordersData.orders.map((o) => (
                <div
                  key={o.key}
                  className="rounded-xl border border-border bg-background px-4 py-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      #{o.orderNumber}{" "}
                      <span className="ml-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold text-primary">
                        {o.source === "shopify" ? t.sourceShopify : t.sourceWeb}
                      </span>{" "}
                      <span className="ml-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-bold text-muted-foreground">
                        {buyerLabel(o)}
                      </span>{" "}
                      <span
                        className={
                          o.paymentStatus === "authorized"
                            ? "ml-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-400"
                            : o.paymentStatus === "paid"
                              ? "ml-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400"
                              : "ml-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-bold text-muted-foreground"
                        }
                      >
                        {paymentLabel(o)}
                      </span>
                    </p>
                    <p className="text-sm font-bold text-foreground">
                      {formatUsd(o.total)}
                    </p>
                  </div>
                  <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                    {o.customerName || o.customerEmail || "—"}
                    {o.customerEmail && o.customerName ? ` · ${o.customerEmail}` : ""}
                    {" · "}
                    {formatDateTime(o.createdAt, locale)}
                  </p>
                  {o.items.length > 0 ? (
                    <p className="mt-0.5 text-[13px] text-muted-foreground">
                      {o.items
                        .slice(0, 4)
                        .map((i) => `${i.title} ×${i.quantity}`)
                        .join(" · ")}
                      {o.items.length > 4 ? ` · +${o.items.length - 4}` : ""}
                    </p>
                  ) : null}
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-muted-foreground">
                    {o.createdByStaffEmail ? (
                      <span>
                        {t.mountedBy}: {o.createdByStaffEmail}
                      </span>
                    ) : null}
                    {o.shopifyAdminUrl ? (
                      <a
                        href={o.shopifyAdminUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-primary hover:underline"
                      >
                        {t.viewInShopify}
                        {o.shopifyOrderId ? ` #${o.shopifyOrderId}` : ""}
                      </a>
                    ) : null}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] text-muted-foreground">
                {t.pageOf} {ordersData.page} {t.ofPages} {ordersData.pageCount} ·{" "}
                {ordersData.total} {t.ordersCount}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={ordersLoading || ordersData.page <= 1}
                  onClick={() =>
                    void loadOrders(
                      ordersData.page - 1,
                      ordersQuery,
                      buyerFilter,
                      paymentFilter,
                    )
                  }
                  className="rounded-lg border border-border px-3 py-2 text-[13px] font-semibold text-foreground transition hover:bg-muted/60 disabled:opacity-50"
                >
                  {t.prevPage}
                </button>
                <button
                  type="button"
                  disabled={ordersLoading || ordersData.page >= ordersData.pageCount}
                  onClick={() =>
                    void loadOrders(
                      ordersData.page + 1,
                      ordersQuery,
                      buyerFilter,
                      paymentFilter,
                    )
                  }
                  className="rounded-lg border border-border px-3 py-2 text-[13px] font-semibold text-foreground transition hover:bg-muted/60 disabled:opacity-50"
                >
                  {t.nextPage}
                </button>
              </div>
            </div>
          </>
        ) : null}
      </section>

      {/* Crear cuentas */}
      <section className={sectionClass}>
        <h2 className={sectionTitle}>
          <UserPlus className="h-5 w-5 text-primary" aria-hidden />
          {t.createTitle}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t.createHint}</p>
        <div className="mt-3 flex gap-2">
          {(["client", "business"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={
                tab === key
                  ? "rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                  : "rounded-xl border border-border px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-muted/60"
              }
            >
              {key === "client" ? t.tabClient : t.tabBusiness}
            </button>
          ))}
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder={tab === "client" ? t.fullName : t.businessName}
            className={inputClass}
          />
          <input
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder={t.email}
            type="email"
            className={inputClass}
          />
          <input
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder={t.phone}
            type="tel"
            className={inputClass}
          />
          {tab === "business" ? (
            <input
              value={form.ein}
              onChange={(e) => setForm({ ...form, ein: e.target.value })}
              placeholder={t.ein}
              className={inputClass}
            />
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void createAccount()}
          disabled={
            creating ||
            form.name.trim().length < 2 ||
            !form.email.includes("@") ||
            (tab === "business" && form.ein.trim().length < 9)
          }
          className="mt-3 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
        >
          {creating ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <UserPlus className="h-4 w-4" aria-hidden />
          )}
          {creating ? t.creating : t.createButton}
        </button>
        {createMsg ? (
          <p className="mt-3 rounded-lg bg-primary/10 px-3 py-2 text-sm font-medium text-primary">
            {createMsg}
          </p>
        ) : null}
        {createError ? (
          <p className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
            {createError}
          </p>
        ) : null}
      </section>

      {/* Compañías pendientes */}
      <section className={sectionClass}>
        <h2 className={sectionTitle}>
          <Building2 className="h-5 w-5 text-primary" aria-hidden />
          {t.pendingTitle}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t.pendingHint}</p>
        {pending.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">{t.pendingEmpty}</p>
        ) : (
          <div className="mt-3 flex flex-col gap-2">
            {pending.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {c.fullName || c.email}
                  </p>
                  <p className="truncate text-[13px] text-muted-foreground">
                    {c.email}
                    {c.phone ? ` · ${c.phone}` : ""}
                    {c.employerIdentificationNumber
                      ? ` · EIN ${c.employerIdentificationNumber}`
                      : ""}
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    {t.requestedOn} {formatDate(c.createdAt, locale)}
                  </p>
                </div>
                <a
                  href="/admin/suscripciones-empresas"
                  className="shrink-0 rounded-lg border border-primary/40 px-3 py-2 text-[13px] font-semibold text-primary transition hover:bg-primary/[0.07]"
                >
                  {t.reviewInAdmin}
                </a>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Auditoría */}
      <section className={sectionClass}>
        <h2 className={sectionTitle}>
          <ClipboardList className="h-5 w-5 text-primary" aria-hidden />
          {t.auditTitle}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t.auditHint}</p>
        {audit.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">{t.auditEmpty}</p>
        ) : (
          <div className="mt-3 flex flex-col gap-2">
            {audit.map((o) => (
              <div
                key={o.orderId}
                className="rounded-xl border border-border bg-background px-4 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">
                    #{o.orderNumber} ·{" "}
                    {o.kind === "pickup"
                      ? t.kindPickup
                      : o.kind === "payment_link"
                        ? t.kindLink
                        : t.kindOrder}{" "}
                    · {o.status}
                  </p>
                  <p className="text-sm font-bold text-foreground">
                    {formatUsd(o.total)}
                  </p>
                </div>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  {t.forClient}: {o.clientName || o.clientEmail} · {t.byStaff}:{" "}
                  {o.staffName || o.staffEmail || "—"} ·{" "}
                  {formatDate(o.createdAt, locale)}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
