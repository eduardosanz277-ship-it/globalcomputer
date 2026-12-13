/**
 * Ayudante de medición del píxel de Meta (Facebook / Instagram Ads).
 *
 * El script base (fbevents.js) se inyecta en el <head> de ambos layouts
 * raíz con el código estándar de la plataforma (dataset «Global
 * Computers Usa», ID 1234973911411885). Ese stub encola las llamadas
 * aunque el SDK (https://connect.facebook.net/en_US/fbevents.js) aún no
 * haya cargado, así que aquí solo hay que invocar `window.fbq` si ya
 * existe; si el píxel estuviera bloqueado (adblock, sin red), la
 * medición se omite en silencio y nunca rompe la página.
 *
 * Eventos cableados:
 * - PageView: snippet base (carga inicial) + MetaPixelTracker (rutas SPA).
 * - ViewContent: MetaViewContentTracker en la ficha de producto.
 * - AddToCart: en las acciones de «agregar al carrito» ya existentes
 *   (ficha, tarjeta, barra fija y sugerencias del cajón).
 * - Purchase: NO se dispara desde este sitio; la compra se completa en
 *   el checkout de Shopify (dominio de Shopify) y la mide la app
 *   Facebook & Instagram de Shopify / el píxel de eventos de cliente.
 *
 * `content_ids` usa el SKU del producto (o de la variante elegida), que
 * es el identificador del artículo en el catálogo de la tienda.
 */

export const META_PIXEL_ID = "1234973911411885";

type FbqFn = (...args: unknown[]) => void;

declare global {
  interface Window {
    fbq?: FbqFn;
  }
}

export function trackMetaEvent(
  eventName: string,
  params?: Record<string, unknown>,
): void {
  if (typeof window === "undefined") return;
  try {
    if (typeof window.fbq === "function") {
      if (params) {
        window.fbq("track", eventName, params);
      } else {
        window.fbq("track", eventName);
      }
    }
  } catch {
    // La medición jamás debe interferir con la navegación del cliente.
  }
}

/** PageView de navegación SPA (el inicial lo dispara el snippet base). */
export function trackMetaPageView(): void {
  trackMetaEvent("PageView");
}

/** Vista de ficha de producto. */
export function trackMetaViewContent(input: {
  contentId: string;
  contentName?: string;
  value?: number;
}): void {
  trackMetaEvent("ViewContent", {
    content_ids: [input.contentId],
    content_type: "product",
    ...(input.contentName ? { content_name: input.contentName } : {}),
    ...(typeof input.value === "number" && input.value > 0
      ? { value: input.value, currency: "USD" }
      : {}),
  });
}

/** Alta de un producto en el carrito (tras confirmarse el alta local). */
export function trackMetaAddToCart(input: {
  contentId: string;
  contentName?: string;
  value?: number;
  numItems?: number;
}): void {
  trackMetaEvent("AddToCart", {
    content_ids: [input.contentId],
    content_type: "product",
    ...(input.contentName ? { content_name: input.contentName } : {}),
    ...(typeof input.value === "number" && input.value > 0
      ? { value: input.value, currency: "USD" }
      : {}),
    ...(typeof input.numItems === "number" && input.numItems > 0
      ? { num_items: input.numItems }
      : {}),
  });
}
