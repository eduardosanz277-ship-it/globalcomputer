/**
 * Batería por ejecución de la cuenta especial del personal
 * (súper cuenta, Jose 2026-12-16 22:25–22:59).
 *
 * Cubre: resolución del rol SOLO desde app_metadata, imposibilidad de
 * auto-elevación (signUp y updateUser con metadata manipulada), la
 * provisión real (pocho1993fres@gmail.com = STAFF; el alias anterior
 * ya no), alta de cliente final activa al instante, alta de compañía
 * que nace pendiente, recogida sin pago para cliente final creada por
 * el personal con auditoría, enlace de pago a precio público exacto
 * con la orden en la cuenta del cliente y la auditoría consultable.
 *
 * Corre contra la base real de Supabase con datos de prueba
 * @example.test y BORRA todo lo que crea al terminar (usuarios y
 * órdenes). En el proceso de prueba se retiran RESEND_API_KEY y
 * GHL_API_TOKEN para que ningún correo ni contacto de CRM salga con
 * datos de prueba: las rutas de código son las reales del sitio;
 * solo se apagan los envíos externos. La llamada de red a Shopify
 * (crear el draft order) se sustituye en la sección G por un doble
 * que calcula con los mismos ayudantes reales de precio y envío,
 * porque las credenciales Admin de Shopify son sensibles en Vercel
 * y no salen con `vercel env pull`; la llamada real de punta a
 * punta se prueba tras el despliegue, contra el sitio en producción
 * y con una sesión real del personal (ver el reporte de entrega).
 *
 * Correr: node --import /tmp/stafftest/register.mjs scripts/test-staff-account.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { SessionUser } from "@/modules/auth/auth.types";

const envPath =
  process.env.STAFF_TEST_ENV ?? path.join(process.cwd(), ".env.production.local");
for (const line of readFileSync(envPath, "utf8").split("\n")) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (!match) continue;
  const [, key, raw] = match;
  if (process.env[key]) continue;
  process.env[key] = raw.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
}
delete process.env.RESEND_API_KEY;
// La bandera y las credenciales Admin de Shopify son sensibles en
// Vercel y el `env pull` las redacta: en este proceso se fija la
// bandera y un token ficticio SOLO para que el chequeo de
// configuración pase; la llamada de red va sustituida (sección G) y
// la vía real se prueba en producción tras el despliegue.
process.env.SHOPIFY_BUSINESS_DRAFT_CHECKOUT = "on";
process.env.SHOPIFY_ADMIN_API_TOKEN = process.env.SHOPIFY_ADMIN_API_TOKEN ?? "prueba-local-sin-uso";
delete process.env.GHL_API_TOKEN;

async function main(): Promise<number> {
  const { createClient } = await import("@supabase/supabase-js");
  const { createSupabaseAdminClient } = await import("@/lib/supabaseAdmin");
  const {
    isStaffAppMetadata,
    formatActAsCookieValue,
    parseActAsCookieValue,
  } = await import("@/lib/staff-act-as");
  const { registerQuoteClient } = await import(
    "@/modules/site/register-quote-client.service"
  );
  const { repoRegisterBusiness } = await import("@/modules/auth/auth.repository");
  const { getStorefrontProductsByIds } = await import(
    "@/modules/catalog/storefront-products.service"
  );
  const { storefrontProductDisplayName } = await import(
    "@/modules/catalog/storefront-product.shared"
  );
  const { resolveStorefrontUnitPrice } = await import("@/lib/storefront-pricing");
  const { cartLineUnitPrice } = await import("@/components/store/cart-line-price");
  const { computeSiteOfferOnSubtotal } = await import("@/lib/site-offer-discount");
  const { getPublicSiteOffer } = await import("@/lib/site-offer.server");
  // Doble del borde de red de Shopify para la sección G (ver cabecera):
  // se instala ANTES de importar el servicio del personal y calcula
  // con los ayudantes reales de precio, oferta y envío del sitio.
  const draftModule = await import(
    "@/modules/commerce/shopify-draft-checkout.service"
  );
  const { quoteShippingService } = await import(
    "@/modules/shipping/shipping.service"
  );
  (draftModule as unknown as Record<string, unknown>).createDraftOrderForBuyer =
    async (input: {
      buyerEmail: string;
      tier: "client" | "business";
      items: { productId: string; qty: number; variantSku?: string | null }[];
      locale?: string | null;
    }) => {
      // Espejo fiel del núcleo real: mismo precio de línea, misma
      // oferta y la misma llamada al motor de envío con sus líneas.
      const ids = [...new Set(input.items.map((i) => i.productId))];
      const prods = await getStorefrontProductsByIds(ids);
      const byId = Object.fromEntries(prods.map((p) => [p.id, p]));
      const offerNow = await getPublicSiteOffer();
      let subtotal = 0;
      let shippingBasisSubtotal = 0;
      const shippingLines = [];
      for (const item of input.items) {
        const p = byId[item.productId];
        if (!p) throw new Error("producto no encontrado en el doble");
        subtotal += cartLineUnitPrice(p, input.tier, item.variantSku ?? undefined) * item.qty;
        const shippingUnit = resolveStorefrontUnitPrice(p, input.tier);
        shippingBasisSubtotal += shippingUnit * item.qty;
        shippingLines.push({
          productId: p.id,
          quantity: item.qty,
          shippingType: p.shipping_type ?? "standard",
          shippingSurchargePerUnit: p.shipping_surcharge_per_unit ?? 0,
          productName: storefrontProductDisplayName(p, input.locale ?? "es"),
          unitPrice: shippingUnit,
        });
      }
      subtotal = Math.round(subtotal * 100) / 100;
      const { discountUsd } = computeSiteOfferOnSubtotal(subtotal, offerNow);
      const quote = await quoteShippingService({
        subtotal: Math.round(shippingBasisSubtotal * 100) / 100,
        lines: shippingLines,
        offer: offerNow,
        locale: input.locale ?? "es",
        audience: input.tier,
      });
      if (quote.status !== "ok") throw new Error("envío no calculable en el doble");
      const shipping = Math.round(quote.shippingTotal * 100) / 100;
      const total = Math.round((subtotal - discountUsd + shipping) * 100) / 100;
      return {
        draftOrderId: "gid://shopify/DraftOrder/PRUEBA-LOCAL",
        draftOrderNumber: "D-PRUEBA",
        invoiceUrl:
          "https://n0e134-e0.myshopify.com/cart/prueba-local-enlace-de-pago",
        customerEmail: input.buyerEmail,
        subtotal,
        discountUsd,
        shippingUsd: shipping,
        total,
      };
    };
  const {
    searchStaffClients,
    listPendingBusinessAccounts,
    listStaffCreatedOrders,
    createStaffPaymentLinkOrder,
    StaffServiceError,
  } = await import("@/modules/staff/staff.service");
  const { createPickupOrderForUser } = await import(
    "@/modules/commerce/store-orders.service"
  );
  const { adminFetch } = await import("@/lib/shopify/admin-client");

  let failures = 0;
  function check(name: string, cond: boolean, extra?: unknown) {
    if (cond) {
      console.log(`PASS  ${name}`);
    } else {
      failures += 1;
      console.log(`FAIL  ${name}`, extra ?? "");
    }
  }

  const admin = createSupabaseAdminClient();
  const TS = Date.now();
  const POCHO_EMAIL = "pocho1993fres@gmail.com";
  const ALIAS_ID = "f6b061d8-e8cf-49af-843a-7868e9f6072b";
  const CLIENT_EMAIL = `prueba-staff-cliente-${TS}@example.test`;
  const BUSINESS_EMAIL = `prueba-staff-empresa-${TS}@example.test`;
  const ATTACKER_EMAIL = `prueba-staff-ataque-${TS}@example.test`;
  const BUSINESS_EIN = "99-7654321";

  let pochoId = "";
  let clientId = "";
  let businessId = "";
  let attackerId = "";
  let pickupOrderId = "";
  let linkOrderId = "";
  let linkDraftId = "";

  async function findAuthUser(email: string) {
    let page = 1;
    for (;;) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw error;
      const hit = data.users.find((u) => (u.email ?? "").toLowerCase() === email);
      if (hit) return hit;
      if (data.users.length < 200) return null;
      page += 1;
    }
  }

  async function deleteUserCompletely(userId: string) {
    await admin.from("profiles").delete().eq("id", userId);
    await admin.auth.admin.deleteUser(userId);
  }

  async function deleteOrderCompletely(orderId: string) {
    await admin.from("store_order_items").delete().eq("store_order_id", orderId);
    await admin.from("store_order_status_history").delete().eq("store_order_id", orderId);
    await admin.from("store_orders").delete().eq("id", orderId);
  }

  try {
    // ─── A. Ayudantes puros ────────────────────────────────────────────
    check("A1 app_metadata STAFF => personal", isStaffAppMetadata({ role: "STAFF" }) === true);
    check("A2 app_metadata CLIENT => no personal", isStaffAppMetadata({ role: "CLIENT" }) === false);
    check("A3 app_metadata vacío/nulo => no personal", isStaffAppMetadata({}) === false && isStaffAppMetadata(null) === false && isStaffAppMetadata(undefined) === false);
    const cookie = formatActAsCookieValue("target-1", "staff-1");
    check("A4 cookie válida se parsea", parseActAsCookieValue(cookie, "staff-1") === "target-1");
    check("A5 cookie de otro empleado no vale", parseActAsCookieValue(cookie, "staff-2") === null);
    check("A6 cookie sobre sí mismo no vale", parseActAsCookieValue(formatActAsCookieValue("staff-1", "staff-1"), "staff-1") === null);
    check("A7 cookie basura no vale", parseActAsCookieValue("basura", "staff-1") === null && parseActAsCookieValue(null, "staff-1") === null);

    // ─── B. Provisión real ─────────────────────────────────────────────
    const pocho = await findAuthUser(POCHO_EMAIL);
    check("B1 pocho existe en Auth", Boolean(pocho));
    pochoId = pocho?.id ?? "";
    check("B2 pocho app_metadata.role = STAFF", pocho?.app_metadata?.role === "STAFF", pocho?.app_metadata);
    const { data: pochoProfile } = await admin.from("profiles").select("role").eq("id", pochoId).maybeSingle();
    check("B3 el perfil de pocho NO es personal (profiles no guarda STAFF)", pochoProfile?.role === "CLIENT", pochoProfile);
    const { data: aliasUser } = await admin.auth.admin.getUserById(ALIAS_ID);
    check("B4 el alias anterior ya NO es personal", aliasUser?.user?.app_metadata?.role !== "STAFF", aliasUser?.user?.app_metadata);

    // ─── C. Auto-elevación: imposible ──────────────────────────────────
    const anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const signUp = await anon.auth.signUp({
      email: ATTACKER_EMAIL,
      password: "Prueba-Ataque-123456",
      options: { data: { full_name: "Ataque Prueba", role: "STAFF" } },
    });
    attackerId = signUp.data.user?.id ?? "";
    check("C0 el signUp público creó el usuario de prueba", Boolean(attackerId), signUp.error);
    if (attackerId) {
      const { data: atk } = await admin.auth.admin.getUserById(attackerId);
      check("C1 signUp con role=STAFF en user_metadata NO crea personal", atk?.user?.app_metadata?.role !== "STAFF", atk?.user?.app_metadata);
      const { data: atkProfile } = await admin.from("profiles").select("role").eq("id", attackerId).maybeSingle();
      check("C2 el perfil del atacante no es STAFF", atkProfile?.role !== "STAFF" && atkProfile?.role === "CLIENT", atkProfile);
      if (signUp.data.session) {
        const upd = await anon.auth.updateUser({ data: { role: "STAFF" } });
        const { data: atk2 } = await admin.auth.admin.getUserById(attackerId);
        check(
          "C3 updateUser(role=STAFF) tampoco eleva: app_metadata intacta",
          !upd.error && atk2?.user?.app_metadata?.role !== "STAFF",
          atk2?.user?.app_metadata,
        );
      } else {
        console.log("SKIP  C3 (el signUp no devolvió sesión; la vía C1 ya prueba el punto)");
      }
    }
    // C3b: con sesión real (alta administrada + entrada con contraseña),
    // el propio usuario intenta elevarse editando su user_metadata.
    const ATTACKER2_EMAIL = `prueba-staff-ataque2-${TS}@example.test`;
    const created2 = await admin.auth.admin.createUser({
      email: ATTACKER2_EMAIL,
      password: "Prueba-Ataque-654321",
      email_confirm: true,
      user_metadata: { full_name: "Ataque Dos", role: "CLIENT" },
    });
    const attacker2Id = created2.data.user?.id ?? "";
    if (attacker2Id) {
      const anon2 = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY!,
        { auth: { autoRefreshToken: false, persistSession: false } },
      );
      const signIn2 = await anon2.auth.signInWithPassword({
        email: ATTACKER2_EMAIL,
        password: "Prueba-Ataque-654321",
      });
      check("C3b-0 el segundo atacante entra con sesión normal", Boolean(signIn2.data.session), signIn2.error);
      const upd2 = await anon2.auth.updateUser({ data: { role: "STAFF" } });
      const { data: atk2b } = await admin.auth.admin.getUserById(attacker2Id);
      check(
        "C3b updateUser({role:STAFF}) con sesión NO eleva: app_metadata sigue sin STAFF",
        !upd2.error && atk2b?.user?.app_metadata?.role !== "STAFF",
        atk2b?.user?.app_metadata,
      );
      await deleteUserCompletely(attacker2Id);
    }
    const repoSource = readFileSync(path.join(process.cwd(), "modules/auth/auth.repository.ts"), "utf8");
    check(
      "C4 el alta automática del login crea CLIENT, nunca STAFF (código)",
      repoSource.includes('user_metadata: { ...(await loginOtpAuthTemplateData(locale)), role: "CLIENT" }'),
    );

    // ─── D. Alta de cliente final por el personal ──────────────────────
    const reg = await registerQuoteClient({
      fullName: "Cliente Prueba Personal",
      email: CLIENT_EMAIL,
      phone: "7865550134",
      locale: "es",
    });
    check("D1 alta de cliente final: creada", reg.status === "created", reg);
    const clientUser = await findAuthUser(CLIENT_EMAIL);
    clientId = clientUser?.id ?? "";
    check("D2 el cliente existe y NO es personal", Boolean(clientUser) && clientUser?.app_metadata?.role === "CLIENT", clientUser?.app_metadata);
    const { data: clientProfile } = await admin.from("profiles").select("role").eq("id", clientId).maybeSingle();
    check("D3 perfil del cliente = CLIENT (activo al instante)", clientProfile?.role === "CLIENT", clientProfile);
    const reg2 = await registerQuoteClient({
      fullName: "Cliente Prueba Personal",
      email: CLIENT_EMAIL,
      phone: "7865550134",
      locale: "es",
    });
    check("D4 segundo alta del mismo correo: exists, sin tocar nada", reg2.status === "exists", reg2);
    const foundByPhone = await searchStaffClients("5550134");
    check("D5 la búsqueda del personal lo encuentra por teléfono", foundByPhone.some((c) => c.id === clientId));
    const foundByEmail = await searchStaffClients(CLIENT_EMAIL.split("@")[0]);
    check("D6 la búsqueda lo encuentra por correo", foundByEmail.some((c) => c.id === clientId));

    // ─── E. Alta de compañía: nace pendiente ───────────────────────────
    await repoRegisterBusiness({
      businessName: "Empresa Prueba Personal SA",
      phone: "7865550135",
      email: BUSINESS_EMAIL,
      employerIdentificationNumber: BUSINESS_EIN,
    });
    const bizUser = await findAuthUser(BUSINESS_EMAIL);
    businessId = bizUser?.id ?? "";
    const { data: bizProfile } = await admin
      .from("profiles")
      .select("role, business_registration_status")
      .eq("id", businessId)
      .maybeSingle();
    check(
      "E1 la compañía nace BUSINESS pendiente (nunca aprobada sola)",
      bizProfile?.role === "BUSINESS" && bizProfile?.business_registration_status === "pending",
      bizProfile,
    );
    const pendingList = await listPendingBusinessAccounts();
    check("E2 aparece en la lista de pendientes de la consola", pendingList.some((c) => c.id === businessId));

    // Producto real simple para las órdenes de prueba.
    const { data: productRows } = await admin
      .from("products")
      .select("id, sku, price_client")
      .eq("active", true)
      .gt("price_client", 5)
      .order("price_client", { ascending: true })
      .limit(1);
    const productId = String(productRows?.[0]?.id ?? "");
    check("E0 hay un producto real para probar", Boolean(productId));
    const [product] = await getStorefrontProductsByIds([productId]);
    const unitClient = resolveStorefrontUnitPrice(product, "client");
    const offer = await getPublicSiteOffer();

    const pendingBizSession: SessionUser = {
      id: businessId,
      email: BUSINESS_EMAIL,
      role: "BUSINESS",
      fullName: "Empresa Prueba Personal SA",
      businessRegistrationStatus: "pending",
    };
    let guardThrew = false;
    try {
      await createPickupOrderForUser({
        user: pendingBizSession,
        staffId: pochoId,
        payload: { items: [{ productId, qty: 1 }], locale: "es" },
      });
    } catch (e) {
      guardThrew = e instanceof Error && /no está aprobada/.test(e.message);
    }
    check("E3 el personal NO puede montar recogida a una compañía sin aprobar", guardThrew);

    // ─── F. Recogida sin pago para cliente final, creada por personal ──
    const clientSession: SessionUser = {
      id: clientId,
      email: CLIENT_EMAIL,
      role: "CLIENT",
      fullName: "Cliente Prueba Personal",
      businessRegistrationStatus: null,
    };
    const expectedPickupSubtotal = Math.round(unitClient * 2 * 100) / 100;
    const { discountUsd: pickupDiscount } = computeSiteOfferOnSubtotal(expectedPickupSubtotal, offer);
    const pickup = await createPickupOrderForUser({
      user: clientSession,
      staffId: pochoId,
      payload: { items: [{ productId, qty: 2 }], locale: "es" },
    });
    pickupOrderId = pickup.id;
    const { data: pickupRow } = await admin
      .from("store_orders")
      .select("user_id")
      .eq("id", pickupOrderId)
      .maybeSingle();
    check("F1 la recogida quedó en la cuenta del cliente final", pickupRow?.user_id === clientId, pickupRow);
    check(
      "F2 total a precios públicos del cliente",
      Math.abs(Number(pickup.total_amount) - (expectedPickupSubtotal - pickupDiscount)) < 0.01,
      { total: pickup.total_amount, expected: expectedPickupSubtotal - pickupDiscount },
    );
    const { data: pickupHistory } = await admin
      .from("store_order_status_history")
      .select("note, changed_by")
      .eq("store_order_id", pickupOrderId)
      .order("created_at", { ascending: true });
    const creationRow = (pickupHistory ?? []).find((h) => h.note === "pickup_order");
    check("F3 auditoría: la creación lleva changed_by = el empleado", creationRow?.changed_by === pochoId, creationRow);
    let selfThrew = false;
    try {
      await createPickupOrderForUser({
        user: clientSession,
        staffId: null,
        payload: { items: [{ productId, qty: 1 }], locale: "es" },
      });
    } catch {
      selfThrew = true;
    }
    check("F4 sin personal, un cliente final NO puede crear recogida (403 de siempre)", selfThrew);

    // ─── G. Enlace de pago a precio exacto del cliente ─────────────────
    const link = await createStaffPaymentLinkOrder({
      client: clientSession,
      staffId: pochoId,
      items: [{ productId, qty: 1 }],
      locale: "es",
    });
    linkOrderId = link.orderId;
    check("G1 invoiceUrl de Shopify devuelta", /^https:\/\//.test(link.invoiceUrl) && link.invoiceUrl.includes("shopify"), link.invoiceUrl);
    const { data: linkOrder } = await admin
      .from("store_orders")
      .select("user_id, total_amount, amount_subtotal")
      .eq("id", linkOrderId)
      .maybeSingle();
    const expectedUnit = Math.round(cartLineUnitPrice(product, "client", undefined) * 100) / 100;
    check("G2 la orden del enlace quedó en la cuenta del cliente", linkOrder?.user_id === clientId, linkOrder);
    check(
      "G3 subtotal = precio público exacto del producto",
      Math.abs(Number(linkOrder?.amount_subtotal) - expectedUnit) < 0.01,
      { subtotal: linkOrder?.amount_subtotal, expectedUnit },
    );
    const { data: linkHistory } = await admin
      .from("store_order_status_history")
      .select("note, changed_by")
      .eq("store_order_id", linkOrderId);
    const linkRow = (linkHistory ?? []).find((h) => String(h.note ?? "").startsWith("shopify_payment_link:"));
    check("G4 el historial guarda el enlace (visible en el perfil del cliente)", Boolean(linkRow));
    check("G5 auditoría: changed_by = el empleado", linkRow?.changed_by === pochoId, linkRow);
    if (linkRow?.note) {
      const parsed = JSON.parse(String(linkRow.note).slice("shopify_payment_link:".length)) as { d?: string; u?: string };
      linkDraftId = parsed.d ?? "";
      check("G6 la nota enlaza el borrador y la URL creados", parsed.u === link.invoiceUrl && linkDraftId.startsWith("gid://"), parsed);
    }

    // ─── H. Auditoría consultable ───────────────────────────────────────
    const audit = await listStaffCreatedOrders();
    const auditPickup = audit.find((o) => o.orderId === pickupOrderId);
    const auditLink = audit.find((o) => o.orderId === linkOrderId);
    check("H1 la auditoría lista la recogida como recogida", auditPickup?.kind === "pickup", auditPickup);
    check("H2 la auditoría lista el enlace como enlace de pago", auditLink?.kind === "payment_link", auditLink);
    check(
      "H3 la auditoría nombra al empleado y al cliente",
      auditLink?.staffEmail === POCHO_EMAIL && auditLink?.clientEmail === CLIENT_EMAIL,
      auditLink,
    );

    // ─── I. El login reconoce al personal ───────────────────────────────
    const gen = await admin.auth.admin.generateLink({ type: "magiclink", email: POCHO_EMAIL });
    const otp = gen.data.properties?.email_otp ?? "";
    check("I1 el login genera código para pocho", otp.length === 6, otp.length);
    const anonPocho = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const verified = await anonPocho.auth.verifyOtp({ email: POCHO_EMAIL, token: otp, type: "magiclink" });
    check(
      "I2 al verificar el código, la sesión de pocho ES personal (app_metadata)",
      Boolean(verified.data.user) && isStaffAppMetadata(verified.data.user?.app_metadata),
      verified.data.user?.app_metadata,
    );
    const genClient = await admin.auth.admin.generateLink({ type: "magiclink", email: CLIENT_EMAIL });
    const otpClient = genClient.data.properties?.email_otp ?? "";
    const anonClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const verifiedClient = await anonClient.auth.verifyOtp({ email: CLIENT_EMAIL, token: otpClient, type: "magiclink" });
    check(
      "I3 al verificar el código, la sesión del cliente NO es personal",
      Boolean(verifiedClient.data.user) && !isStaffAppMetadata(verifiedClient.data.user?.app_metadata),
      verifiedClient.data.user?.app_metadata,
    );
  } catch (error) {
    failures += 1;
    console.error("ERROR inesperado en la batería:", error);
  } finally {
    // ─── Limpieza total de los datos de prueba ─────────────────────────
    try {
      if (linkDraftId && !linkDraftId.includes("PRUEBA-LOCAL")) {
        await adminFetch(
          `mutation DraftOrderDelete($input: DraftOrderDeleteInput!) { draftOrderDelete(input: $input) { deletedDraftOrderId userErrors { field message } } }`,
          { input: { id: linkDraftId } },
        );
        console.log("CLEANUP draft order de Shopify borrado:", linkDraftId);
      }
    } catch (e) {
      console.log("CLEANUP draft order: revisar manualmente", linkDraftId, e);
    }
    if (pickupOrderId) await deleteOrderCompletely(pickupOrderId);
    if (linkOrderId) await deleteOrderCompletely(linkOrderId);
    if (businessId) await deleteUserCompletely(businessId);
    if (clientId) await deleteUserCompletely(clientId);
    if (attackerId) await deleteUserCompletely(attackerId);
    console.log("CLEANUP usuarios y órdenes de prueba borrados");
  }


  return failures;
}

main().then((failuresCount) => {
  console.log(failuresCount === 0 ? "\nBATERÍA COMPLETA: TODO PASA" : `\nBATERÍA: ${failuresCount} FALLO(S)`);
  process.exit(failuresCount === 0 ? 0 : 1);
});
