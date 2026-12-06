import {
  gcCartClear,
  gcCartLineKey,
  gcCartRead,
  gcCartRemoveProduct,
  gcCartSetQty,
  type GcCartItem,
} from "@/lib/store-cart";

/**
 * Reconciliación del carrito local tras un checkout alojado en Shopify.
 *
 * El carrito del sitio vive en localStorage y el pago ocurre en el dominio
 * de Shopify: el sitio nunca recibe un «success_url» como con Stripe, así
 * que sin esto el carrito local quedaba intacto tras pagar y el cliente
 * volvía a ver lo ya comprado (reporte de Jose, 2026-12-05, orden #1002).
 *
 * Mecanismo (el documentado por Shopify para carritos headless): al lanzar
 * el checkout se guarda el id del carrito de Shopify creado para esa
 * compra. Shopify BORRA el carrito cuando su checkout se completa y lo
 * conserva si el checkout se abandona. En la siguiente visita al sitio se
 * consulta ese id: si ya no existe, la compra se completó y se retiran del
 * carrito local exactamente las líneas compradas; si existe, el cliente no
 * pagó y su carrito se queda como estaba. Cualquier error conserva el
 * carrito: un carrito lleno es preferible a uno vaciado por error.
 */
export const GC_PENDING_CHECKOUT_KEY = "gc-pending-checkout";

/** Pasada esta edad el registro se descarta sin tocar el carrito. */
const MAX_PENDING_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type PendingCheckout = {
  cartId: string;
  lines: GcCartItem[];
  at: number;
};

export function savePendingCheckout(cartId: string, lines: GcCartItem[]): void {
  if (typeof window === "undefined") return;
  try {
    const record: PendingCheckout = {
      cartId,
      lines: lines.map((l) => ({ ...l })),
      at: Date.now(),
    };
    localStorage.setItem(GC_PENDING_CHECKOUT_KEY, JSON.stringify(record));
  } catch {
    // Sin almacenamiento no hay reconciliación posible; el flujo sigue.
  }
}

export function readPendingCheckout(): PendingCheckout | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(GC_PENDING_CHECKOUT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCheckout>;
    if (
      typeof parsed.cartId !== "string" ||
      !parsed.cartId ||
      !Array.isArray(parsed.lines) ||
      typeof parsed.at !== "number"
    ) {
      return null;
    }
    return { cartId: parsed.cartId, lines: parsed.lines, at: parsed.at };
  } catch {
    return null;
  }
}

export function clearPendingCheckout(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(GC_PENDING_CHECKOUT_KEY);
  } catch {
    // Nada que limpiar si el almacenamiento falla.
  }
}

function sameLines(a: GcCartItem[], b: GcCartItem[]): boolean {
  if (a.length !== b.length) return false;
  const byKey = new Map(b.map((l) => [gcCartLineKey(l), l.qty]));
  return a.every((l) => byKey.get(gcCartLineKey(l)) === l.qty);
}

let reconciling = false;

/**
 * Ejecuta la reconciliación una vez por carga si hay un checkout pendiente.
 * Nunca lanza: cualquier fallo deja el carrito local intacto.
 */
export async function reconcilePendingCheckout(): Promise<void> {
  if (typeof window === "undefined" || reconciling) return;
  const pending = readPendingCheckout();
  if (!pending) return;
  if (Date.now() - pending.at > MAX_PENDING_AGE_MS) {
    clearPendingCheckout();
    return;
  }
  reconciling = true;
  try {
    const res = await fetch("/api/checkout/cart-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cartId: pending.cartId }),
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = (await res.json().catch(() => null)) as {
      exists?: unknown;
    } | null;
    if (!data || typeof data.exists !== "boolean") return;
    if (data.exists) {
      // El carrito de Shopify sigue vivo: el checkout no se completó
      // (abandonado o aún abierto en otra pestaña). No se toca nada.
      return;
    }

    // Shopify ya borró el carrito: la compra se completó. Se retiran del
    // carrito local solo las líneas compradas; lo añadido después de
    // volver (si el cliente ya empezó otra compra) se conserva.
    const current = gcCartRead();
    if (current.length === 0) {
      clearPendingCheckout();
      return;
    }
    if (sameLines(current, pending.lines)) {
      await gcCartClear();
    } else {
      for (const bought of pending.lines) {
        const local = current.find(
          (l) => gcCartLineKey(l) === gcCartLineKey(bought),
        );
        if (!local) continue;
        if (local.qty <= bought.qty) {
          await gcCartRemoveProduct(local.productId, local.variantSku).catch(
            () => undefined,
          );
        } else {
          await gcCartSetQty(
            local.productId,
            local.qty - bought.qty,
            undefined,
            local.variantSku,
          ).catch(() => undefined);
        }
      }
    }
    clearPendingCheckout();
  } catch {
    // Red caída o respuesta inválida: el carrito se conserva y la
    // comprobación se reintenta en la próxima visita.
  } finally {
    reconciling = false;
  }
}
