/**
 * Cliente mínimo de la Shopify Admin API (GraphQL), solo servidor.
 * Sin dependencias nuevas: usa `fetch` de Node 18+.
 *
 * El token de Admin API es un SECRETO (app personalizada de la tienda):
 * viaja en el encabezado `X-Shopify-Access-Token` leído de la
 * configuración de entorno; nunca se escribe en código ni en logs.
 * Si no hay token configurado, {@link getShopifyAdminConfig} devuelve
 * null y este cliente ni siquiera debe llamarse (ver el interruptor en
 * `lib/shopify/config.ts`).
 */

import {
  getShopifyAdminConfig,
  ShopifyConfigError,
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

/**
 * Ejecuta una operación GraphQL contra la Admin API.
 * Lanza {@link ShopifyAdminError} ante fallo de red, HTTP o GraphQL, y
 * {@link ShopifyConfigError} si falta la credencial de Admin API.
 */
export async function adminFetch<TData>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<TData> {
  const config = getShopifyAdminConfig();
  if (!config) {
    throw new ShopifyConfigError(
      "Shopify Admin API no está configurada (falta SHOPIFY_ADMIN_API_TOKEN en el servidor).",
    );
  }

  let res: Response;
  try {
    res = await fetch(config.adminGraphqlEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Shopify-Access-Token": config.adminAccessToken,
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
