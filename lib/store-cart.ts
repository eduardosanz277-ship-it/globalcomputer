import {
  ensureCartMeta,
  extendCartExpiration,
  getCartMeta,
  clearCartMeta,
} from "@/lib/cart-meta";
import {
  reserveCartItem as reserveCartItemSchema,
  releaseCartReservations,
} from "@/lib/cart-reservation";

export const GC_CART_STORAGE_KEY = "gc-store-cart";
export const GC_CART_OPEN_EVENT = "gc-cart-open";
/**
 * Se disparó un alta en el carrito. Ya NO abre el cajón: lo escucha el aviso
 * breve «Añadido al carrito» (CartAddedToast), que ofrece abrirlo a demanda.
 */
export const GC_CART_ADDED_EVENT = "gc-cart-added";

/** Selección de variante con la que se añade un producto configurable. */
export type GcCartVariantSelection = {
  sku: string;
  options: Record<string, string>;
};

export type GcCartItem = {
  productId: string;
  qty: number;
  /**
   * SKU de la variante elegida (kits configurables). Sin variante, la línea
   * es el producto simple y el checkout resuelve `product.sku`.
   */
  variantSku?: string;
  /** Opciones elegidas, para mostrar la configuración en la línea. */
  variantOptions?: Record<string, string>;
};

/** Clave de línea: la deduplicación es por producto + variante. */
export function gcCartLineKey(
  item: Pick<GcCartItem, "productId" | "variantSku">,
): string {
  return `${item.productId}::${item.variantSku ?? ""}`;
}

function parseVariantOptions(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const options: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value != null && String(value).trim() !== "") {
      options[key] = String(value);
    }
  }
  return Object.keys(options).length > 0 ? options : undefined;
}

function readCartStorage(): GcCartItem[] {
  try {
    const raw = localStorage.getItem(GC_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is GcCartItem =>
          typeof x === "object" &&
          x !== null &&
          "productId" in x &&
          typeof (x as GcCartItem).productId === "string" &&
          "qty" in x &&
          typeof (x as GcCartItem).qty === "number",
      )
      .map((x) => {
        const item: GcCartItem = {
          productId: x.productId,
          qty: Math.max(1, Math.floor(Number(x.qty)) || 1),
        };
        if (typeof x.variantSku === "string" && x.variantSku.trim() !== "") {
          item.variantSku = x.variantSku;
          const options = parseVariantOptions(x.variantOptions);
          if (options) item.variantOptions = options;
        }
        return item;
      });
  } catch {
    return [];
  }
}

function writeCartStorage(items: GcCartItem[]): void {
  localStorage.setItem(GC_CART_STORAGE_KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent("gc-cart-changed"));
}

function clearCartStorage(): void {
  localStorage.removeItem(GC_CART_STORAGE_KEY);
  window.dispatchEvent(new CustomEvent("gc-cart-changed"));
}

/** Marca de la última recuperación por expiración (evita ráfagas duplicadas). */
let lastCartRecoveryAt = 0;

/**
 * El token de reservas expiró: el carrito NO se borra. Se rota el token y se
 * re-reservan las líneas guardadas, para que el cliente conserve sus
 * productos aunque el recorrido dure más que la ventana de reserva (p. ej.
 * crear su cuenta y volver: el carrito lo espera intacto).
 */
function recoverExpiredCart(expiredToken: string): void {
  const now = Date.now();
  if (now - lastCartRecoveryAt < 5000) return;
  lastCartRecoveryAt = now;
  const items = readCartStorage();
  const meta = ensureCartMeta();
  void releaseCartReservations(expiredToken).catch(() => undefined);
  if (items.length === 0) return;
  const totals = new Map<string, number>();
  for (const item of items) {
    totals.set(item.productId, (totals.get(item.productId) ?? 0) + item.qty);
  }
  for (const [productId, qty] of totals) {
    void reserveCartItemSchema(meta.token, productId, qty, "set").catch(
      () => undefined,
    );
  }
}

function ensureActiveCartMeta() {
  const meta = getCartMeta();
  if (meta && new Date(meta.expiresAt).getTime() <= Date.now()) {
    recoverExpiredCart(meta.token);
  }
  return ensureCartMeta();
}

export function gcCartRead(): GcCartItem[] {
  if (typeof window === "undefined") return [];
  const meta = getCartMeta();
  if (meta) {
    if (new Date(meta.expiresAt).getTime() <= Date.now()) {
      recoverExpiredCart(meta.token);
    } else {
      // Ventana deslizante real: consultar el carrito también es actividad.
      extendCartExpiration(meta.token);
    }
  }
  return readCartStorage();
}

/**
 * Renueva la ventana del carrito sin tocar sus productos. Lo usan las
 * pantallas de cuenta (registro/login) para que el recorrido de crear la
 * cuenta no deje expirar el carrito del invitado.
 */
export function gcCartTouch(): void {
  if (typeof window === "undefined") return;
  const meta = getCartMeta();
  if (!meta) return;
  if (new Date(meta.expiresAt).getTime() <= Date.now()) {
    recoverExpiredCart(meta.token);
    return;
  }
  extendCartExpiration(meta.token);
}

const GC_AUTH_NEXT_KEY = "gc-auth-next";

/** Recuerda a dónde debe volver el cliente tras crear la cuenta o iniciar sesión. */
export function gcSetAuthNext(path: string): void {
  if (typeof window === "undefined") return;
  if (!path.startsWith("/")) return;
  try {
    sessionStorage.setItem(GC_AUTH_NEXT_KEY, path);
  } catch {
    // Almacenamiento no disponible: se mantiene el destino por defecto.
  }
}

/** Lee y consume el destino guardado antes de autenticarse. */
export function gcTakeAuthNext(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(GC_AUTH_NEXT_KEY);
    if (value) sessionStorage.removeItem(GC_AUTH_NEXT_KEY);
    return value && value.startsWith("/") ? value : null;
  } catch {
    return null;
  }
}

function findLineIndex(items: GcCartItem[], productId: string, variantSku?: string): number {
  return items.findIndex(
    (x) => x.productId === productId && (x.variantSku ?? undefined) === (variantSku ?? undefined),
  );
}

/** Cantidad total reservada en local para un producto sumando sus variantes. */
function localProductTotal(items: GcCartItem[], productId: string, exceptVariantSku?: string): number {
  return items
    .filter((x) => x.productId === productId && x.variantSku !== exceptVariantSku)
    .reduce((sum, x) => sum + x.qty, 0);
}

function updateLocalLine(productId: string, qty: number, variantSku?: string): void {
  const items = readCartStorage();
  const index = findLineIndex(items, productId, variantSku);
  if (qty <= 0) {
    if (index >= 0) {
      items.splice(index, 1);
      writeCartStorage(items);
    }
    return;
  }
  if (index >= 0) {
    items[index] = { ...items[index], qty };
  } else {
    items.push(
      variantSku ? { productId, qty, variantSku } : { productId, qty },
    );
  }
  writeCartStorage(items);
}

export async function gcCartAddProduct(
  productId: string,
  qty = 1,
  variant?: GcCartVariantSelection,
  options?: {
    /**
     * Sin aviso cuando el alta ocurre dentro del propio cajón (sugerencias
     * «Completa tu compra»): el cajón ya está abierto y la vista se actualiza.
     */
    notifyAdded?: boolean;
  },
): Promise<void> {
  if (typeof window === "undefined") return;
  const meta = ensureActiveCartMeta();
  // La reserva del servidor es por producto (el stock vive en el producto);
  // la variante solo separa la línea local y el SKU que paga el checkout.
  const response = await reserveCartItemSchema(meta.token, productId, qty, "add");
  if (variant?.sku) {
    const items = readCartStorage();
    const index = findLineIndex(items, productId, variant.sku);
    const previous = index >= 0 ? items[index].qty : 0;
    // La respuesta trae el total reservado del producto: esta línea no puede
    // pasar de ese total menos lo que ocupan las demás variantes.
    const others = localProductTotal(items, productId, variant.sku);
    const nextQty = Math.min(previous + qty, Math.max(previous, response.qty - others));
    if (index >= 0) {
      items[index] = {
        ...items[index],
        qty: nextQty,
        variantOptions: variant.options,
      };
    } else {
      items.push({
        productId,
        qty: nextQty,
        variantSku: variant.sku,
        variantOptions: variant.options,
      });
    }
    writeCartStorage(items);
  } else {
    updateLocalLine(productId, response.qty);
  }
  extendCartExpiration(meta.token);
  // Agregar ya no abre el cajón: solo avisa (toast con «Ver carrito»).
  if (options?.notifyAdded !== false) {
    window.dispatchEvent(new CustomEvent(GC_CART_ADDED_EVENT));
  }
}

export async function gcCartRemoveProduct(
  productId: string,
  variantSku?: string,
): Promise<void> {
  if (typeof window === "undefined") return;
  const meta = ensureActiveCartMeta();
  if (variantSku) {
    // Se libera solo la parte de la reserva del producto que no usan las
    // demás variantes que quedan en el carrito.
    const items = readCartStorage();
    const remaining = localProductTotal(items, productId, variantSku);
    await reserveCartItemSchema(meta.token, productId, remaining, "set");
    updateLocalLine(productId, 0, variantSku);
  } else {
    await reserveCartItemSchema(meta.token, productId, 0, "set");
    const items = readCartStorage().filter((x) => x.productId !== productId);
    writeCartStorage(items);
  }
  extendCartExpiration(meta.token);
}

export async function gcCartSetQty(
  productId: string,
  qty: number,
  maxQty?: number,
  variantSku?: string,
): Promise<void> {
  if (typeof window === "undefined") return;
  const meta = ensureActiveCartMeta();
  const normalizedQty = Math.max(0, Math.floor(qty) || 0);
  const capped =
    maxQty != null && Number.isFinite(maxQty)
      ? Math.min(normalizedQty, Math.max(0, Math.floor(maxQty)))
      : normalizedQty;
  if (variantSku) {
    const items = readCartStorage();
    const others = localProductTotal(items, productId, variantSku);
    await reserveCartItemSchema(meta.token, productId, others + capped, "set");
    updateLocalLine(productId, capped, variantSku);
  } else {
    await reserveCartItemSchema(meta.token, productId, capped, "set");
    updateLocalLine(productId, capped);
  }
  extendCartExpiration(meta.token);
}

export async function gcCartClear(): Promise<void> {
  if (typeof window === "undefined") return;
  const meta = getCartMeta();
  clearCartMeta();
  clearCartStorage();
  if (meta?.token) {
    await releaseCartReservations(meta.token).catch(() => undefined);
  }
}

export function gcCartTotalUnits(items: GcCartItem[]): number {
  return items.reduce((sum, x) => sum + x.qty, 0);
}
