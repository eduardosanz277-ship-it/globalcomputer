/**
 * Configuración de la integración headless con Shopify (solo servidor).
 *
 * Interruptor de proveedor de checkout:
 * - `CHECKOUT_PROVIDER=stripe` (por defecto) → flujo actual con Stripe Checkout.
 * - `CHECKOUT_PROVIDER=shopify` → el checkout se crea en Shopify (Storefront API)
 *   y el cliente paga en el checkout alojado de Shopify.
 *
 * Variables requeridas cuando el proveedor es Shopify:
 * - `SHOPIFY_STORE_DOMAIN` — p. ej. `n0e134-e0.myshopify.com` (sin protocolo).
 * - `SHOPIFY_STOREFRONT_ACCESS_TOKEN` — token PÚBLICO de Storefront API
 *   (canal Headless). Es un token público por diseño, pero se mantiene en
 *   variables de entorno para poder rotarlo sin tocar código.
 * - `SHOPIFY_API_VERSION` — opcional, por defecto `2025-10`.
 */

export type CheckoutProvider = "stripe" | "shopify";

export function getCheckoutProvider(): CheckoutProvider {
  const raw = process.env.CHECKOUT_PROVIDER?.trim().toLowerCase();
  return raw === "shopify" ? "shopify" : "stripe";
}

export type ShopifyConfig = {
  storeDomain: string;
  storefrontAccessToken: string;
  apiVersion: string;
  graphqlEndpoint: string;
};

export class ShopifyConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShopifyConfigError";
  }
}

export function getShopifyConfig(): ShopifyConfig {
  const storeDomain = process.env.SHOPIFY_STORE_DOMAIN?.trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  const storefrontAccessToken =
    process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN?.trim();
  const apiVersion = process.env.SHOPIFY_API_VERSION?.trim() || "2025-10";

  if (!storeDomain || !storefrontAccessToken) {
    throw new ShopifyConfigError(
      "Shopify no está configurado (faltan SHOPIFY_STORE_DOMAIN o SHOPIFY_STOREFRONT_ACCESS_TOKEN en el servidor).",
    );
  }

  return {
    storeDomain,
    storefrontAccessToken,
    apiVersion,
    graphqlEndpoint: `https://${storeDomain}/api/${apiVersion}/graphql.json`,
  };
}

/**
 * Pago de compañía por draft order en tiempo real (vía a1 de la
 * investigación de la brecha de envío, 2026-12-15): cuando el comprador es
 * una compañía aprobada, el «Pagar» crea un draft order por la Admin API
 * con el precio exacto de compañía por línea y la línea de envío del motor
 * web, en vez del carrito anónimo de Storefront (que cobra el precio
 * público y el envío del perfil clásico, gratis desde $149 para todos).
 *
 * Interruptor DOBLE, apagado por defecto:
 * - `SHOPIFY_BUSINESS_DRAFT_CHECKOUT=on` (o `true`/`1`/`yes`), y
 * - una credencial de Admin API disponible, en cualquiera de sus formas:
 *   a) `SHOPIFY_APP_CLIENT_ID` + `SHOPIFY_APP_CLIENT_SECRET` — la app
 *      «Global Checkout» creada en el Dev Dashboard nuevo de Shopify NO
 *      expone un token estático: se autentica con el intercambio
 *      «client credentials» (`POST /admin/oauth/access_token` con
 *      `grant_type=client_credentials`), que el cliente Admin ejecuta y
 *      cachea en memoria (ver `lib/shopify/admin-client.ts`).
 *   b) `SHOPIFY_ADMIN_API_TOKEN` — token estático directo, como respaldo
 *      (p. ej. una app heredada); si existe, tiene prioridad.
 *   El dominio y la versión reutilizan `SHOPIFY_STORE_DOMAIN` y
 *   `SHOPIFY_API_VERSION` (ya existentes).
 *
 * Sin AMBAS cosas, `getShopifyAdminConfig()` devuelve null y el
 * comportamiento del checkout es exactamente el actual. Las credenciales
 * son secretos: viven solo en variables de entorno del servidor
 * (Vercel), nunca en código ni en logs.
 */
export type ShopifyAdminConfig = {
  storeDomain: string;
  /** Token estático directo (respaldo); undefined si se usa el par cliente/secreto. */
  staticAccessToken?: string;
  /** Par de la app del Dev Dashboard (intercambio client credentials). */
  clientId?: string;
  clientSecret?: string;
  apiVersion: string;
  adminGraphqlEndpoint: string;
  /** Endpoint OAuth para el intercambio client credentials. */
  tokenEndpoint: string;
};

export function getShopifyAdminConfig(): ShopifyAdminConfig | null {
  const storeDomain = process.env.SHOPIFY_STORE_DOMAIN?.trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  const staticAccessToken = process.env.SHOPIFY_ADMIN_API_TOKEN?.trim();
  const clientId = process.env.SHOPIFY_APP_CLIENT_ID?.trim();
  const clientSecret = process.env.SHOPIFY_APP_CLIENT_SECRET?.trim();
  const apiVersion = process.env.SHOPIFY_API_VERSION?.trim() || "2025-10";

  const hasStatic = Boolean(staticAccessToken);
  const hasClientPair = Boolean(clientId && clientSecret);

  if (!storeDomain || (!hasStatic && !hasClientPair)) {
    return null;
  }

  return {
    storeDomain,
    staticAccessToken: hasStatic ? staticAccessToken : undefined,
    clientId: hasClientPair ? clientId : undefined,
    clientSecret: hasClientPair ? clientSecret : undefined,
    apiVersion,
    adminGraphqlEndpoint: `https://${storeDomain}/admin/api/${apiVersion}/graphql.json`,
    tokenEndpoint: `https://${storeDomain}/admin/oauth/access_token`,
  };
}

export function isShopifyBusinessDraftCheckoutEnabled(): boolean {
  const raw = process.env.SHOPIFY_BUSINESS_DRAFT_CHECKOUT?.trim().toLowerCase();
  const flagOn = raw === "on" || raw === "true" || raw === "1" || raw === "yes";
  return flagOn && getShopifyAdminConfig() !== null;
}
