/**
 * Cliente mínimo de la Shopify Admin API (GraphQL), solo servidor.
 * Sin dependencias nuevas: usa `fetch` de Node 18+.
 *
 * Credencial de Admin API (SECRETOS, solo en variables de entorno):
 * - Respaldo: `SHOPIFY_ADMIN_API_TOKEN`, token estático que viaja en el
 *   encabezado `X-Shopify-Access-Token`.
 * - Vía real de la app «Global Checkout» (Dev Dashboard nuevo de
 *   Shopify): NO hay token estático visible; la app se autentica con su
 *   ID de cliente y su secreto (`SHOPIFY_APP_CLIENT_ID` /
 *   `SHOPIFY_APP_CLIENT_SECRET`) mediante el intercambio
 *   «client credentials» contra `POST /admin/oauth/access_token`. El
 *   `access_token` resultante se cachea EN MEMORIA con su caducidad
 *   (`expires_in`) y se re-intercambia al expirar (con margen) o ante
 *   un 401, con un único reintento por llamada.
 *
 * Si no hay credencial configurada, {@link getShopifyAdminConfig}
 * devuelve null y este cliente ni siquiera debe llamarse (ver el
 * interruptor en `lib/shopify/config.ts`). Ningún secreto se escribe
 * en código ni en logs.
 */

import {
  getShopifyAdminConfig,
  ShopifyConfigError,
  type ShopifyAdminConfig,
} from "@/lib/shopify/config";

export class ShopifyAdminError extends Error {
  constructor(
    message: string,
    public statusCode: number = 502,
  ) {
    super(message);
    this.name = "ShopifyAdminError";
  }
}

type GraphQLErrorItem = { message?: string };

type GraphQLResponse<T> = {
  data?: T;
  errors?: GraphQLErrorItem[];
};

/** Margen de seguridad: se re-intercambia antes de la caducidad real. */
const TOKEN_EXPIRY_SAFETY_MS = 60_000;
/** Caducidad por defecto si Shopify no devolviera `expires_in`. */
const TOKEN_DEFAULT_TTL_MS = 3_600_000;

type CachedToken = { token: string; expiresAtMs: number };

let cachedToken: CachedToken | null = null;
let pendingExchange: Promise<string> | null = null;

/**
 * Intercambia el par cliente/secreto por un `access_token` y lo cachea.
 * Deduplica intercambios simultáneos con una promesa en curso.
 */
async function exchangeClientCredentials(
  config: ShopifyAdminConfig,
): Promise<string> {
  if (pendingExchange) {
    return pendingExchange;
  }

  pendingExchange = (async () => {
    let res: Response;
    try {
      res = await fetch(config.tokenEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          grant_type: "client_credentials",
          client_id: config.clientId,
          client_secret: config.clientSecret,
        }),
        cache: "no-store",
      });
    } catch {
      throw new ShopifyAdminError(
        "No se pudo contactar con Shopify. Inténtalo de nuevo.",
        503,
      );
    }

    if (!res.ok) {
      throw new ShopifyAdminError(
        `Shopify rechazó la autenticación de la app (HTTP ${res.status}).`,
        503,
      );
    }

    const payload = (await res.json().catch(() => null)) as {
      access_token?: string;
      expires_in?: number;
    } | null;

    if (!payload?.access_token) {
      throw new ShopifyAdminError(
        "Shopify no devolvió un token de acceso válido.",
        502,
      );
    }

    const ttlMs =
      typeof payload.expires_in === "number" && payload.expires_in > 0
        ? payload.expires_in * 1000
        : TOKEN_DEFAULT_TTL_MS;
    cachedToken = {
      token: payload.access_token,
      expiresAtMs: Date.now() + ttlMs,
    };
    return payload.access_token;
  })();

  try {
    return await pendingExchange;
  } finally {
    pendingExchange = null;
  }
}

/**
 * Resuelve el token de acceso vigente: el estático si está configurado;
 * si no, el del intercambio client credentials (cacheado en memoria,
 * con re-intercambio forzado cuando `forceRefresh` es true).
 */
async function resolveAccessToken(
  config: ShopifyAdminConfig,
  forceRefresh = false,
): Promise<string> {
  if (config.staticAccessToken) {
    return config.staticAccessToken;
  }

  if (
    !forceRefresh &&
    cachedToken &&
    cachedToken.expiresAtMs - TOKEN_EXPIRY_SAFETY_MS > Date.now()
  ) {
    return cachedToken.token;
  }

  return exchangeClientCredentials(config);
}

async function postGraphQL<TData>(
  config: ShopifyAdminConfig,
  accessToken: string,
  query: string,
  variables?: Record<string, unknown>,
): Promise<Response> {
  try {
    return await fetch(config.adminGraphqlEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Shopify-Access-Token": accessToken,
      },
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
    });
  } catch {
    throw new ShopifyAdminError(
      "No se pudo contactar con Shopify. Inténtalo de nuevo.",
      503,
    );
  }
}

/**
 * Ejecuta una operación GraphQL contra la Admin API.
 * Lanza {@link ShopifyAdminError} ante fallo de red, HTTP o GraphQL, y
 * {@link ShopifyConfigError} si falta la credencial de Admin API.
 * Con credencial por intercambio, un 401 invalida la caché y reintenta
 * UNA sola vez con un token recién intercambiado.
 */
export async function adminFetch<TData>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<TData> {
  const config = getShopifyAdminConfig();
  if (!config) {
    throw new ShopifyConfigError(
      "Shopify Admin API no está configurada (faltan las credenciales de la app de Shopify en el servidor).",
    );
  }

  let accessToken = await resolveAccessToken(config);
  let res = await postGraphQL<TData>(config, accessToken, query, variables);

  if (res.status === 401 && !config.staticAccessToken) {
    // Token intercambiado caducado o revocado: re-intercambiar y
    // reintentar una única vez.
    cachedToken = null;
    accessToken = await resolveAccessToken(config, true);
    res = await postGraphQL<TData>(config, accessToken, query, variables);
  }

  if (!res.ok) {
    throw new ShopifyAdminError(
      `Shopify respondió con un error (HTTP ${res.status}).`,
      res.status === 401 || res.status === 403 ? 503 : 502,
    );
  }

  const payload = (await res.json().catch(() => null)) as
    | GraphQLResponse<TData>
    | null;

  if (!payload || (!payload.data && !payload.errors)) {
    throw new ShopifyAdminError("Respuesta no válida de Shopify.", 502);
  }

  if (payload.errors?.length) {
    const first = payload.errors.find((e) => e.message)?.message;
    throw new ShopifyAdminError(
      first
        ? `Error de Shopify: ${first}`
        : "Shopify devolvió un error inesperado.",
      502,
    );
  }

  if (!payload.data) {
    throw new ShopifyAdminError("Respuesta no válida de Shopify.", 502);
  }

  return payload.data;
}
