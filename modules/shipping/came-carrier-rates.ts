/**
 * Tarifa calculada CAME para el carrier service de Shopify (tabla de Jose
 * del 2026-12-19, con el descuento por unidades de las 14:31).
 *
 * Shopify llama al callback de cada servicio con SOLO los productos del
 * perfil de entrega al que el servicio está adjunto, así que el grupo
 * viene dado por el servicio (la URL) y la fórmula se aplica sobre los
 * ítems recibidos:
 * - paqueteria: 10% exacto del subtotal de los ítems, mínimo $14.99, sin
 *   máximo, por pedido.
 * - motores/barreras/torniquetes/bolardos: tarifa por unidad; la primera
 *   unidad paga completo y de la segunda en adelante cada una paga 15%
 *   menos (factor 0.85), agregando cantidades de todo el grupo.
 * Sin envío gratis nunca: este servicio solo devuelve su tarifa.
 */

export const CAME_CARRIER_GROUPS = [
  "paqueteria",
  "motores",
  "barreras",
  "torniquete_sencillo",
  "torniquete_doble",
  "torniquete_cintura",
  "bolardos",
] as const;

export type CameCarrierGroup = (typeof CAME_CARRIER_GROUPS)[number];

const FREIGHT_FEE_USD: Partial<Record<CameCarrierGroup, number>> = {
  motores: 69,
  barreras: 299,
  torniquete_sencillo: 499,
  torniquete_doble: 799,
  torniquete_cintura: 199,
  bolardos: 499,
};

const EXTRA_UNIT_FACTOR = 0.85;
const PARCEL_RATE = 0.1;
const PARCEL_MIN_USD = 14.99;

export const CAME_CARRIER_SERVICE_NAME: Record<CameCarrierGroup, string> = {
  paqueteria: "Envío",
  motores: "Envío",
  barreras: "Envío por flete",
  torniquete_sencillo: "Envío por flete",
  torniquete_doble: "Envío por flete",
  torniquete_cintura: "Envío por flete",
  bolardos: "Envío por flete",
};

export type CarrierRateItem = {
  quantity?: number;
  /** Precio unitario en CENTAVOS, como lo envía Shopify. */
  price?: number;
  requires_shipping?: boolean;
};

function roundCents(n: number): number {
  return Math.round(n);
}

/**
 * Precio total del envío en CENTAVOS para los ítems que Shopify mandó a
 * este grupo, o null si no hay ítems despachables (se responde sin
 * tarifas).
 */
export function computeCameCarrierTotalCents(
  group: CameCarrierGroup,
  items: CarrierRateItem[],
): number | null {
  const shippable = items.filter((i) => i && i.requires_shipping !== false);
  if (shippable.length === 0) return null;

  if (group === "paqueteria") {
    const subtotalCents = shippable.reduce(
      (s, i) => s + (Number(i.price) || 0) * Math.max(0, Math.floor(i.quantity ?? 0)),
      0,
    );
    if (subtotalCents <= 0) return null;
    return Math.max(
      Math.round(PARCEL_MIN_USD * 100),
      roundCents(subtotalCents * PARCEL_RATE),
    );
  }

  const fee = FREIGHT_FEE_USD[group];
  if (!fee) return null;
  const qty = shippable.reduce(
    (s, i) => s + Math.max(0, Math.floor(i.quantity ?? 0)),
    0,
  );
  if (qty <= 0) return null;
  const totalUsd = fee + fee * EXTRA_UNIT_FACTOR * (qty - 1);
  return roundCents(totalUsd * 100);
}

/** Suma N días hábiles a una fecha (para el rango de entrega estimado). */
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from);
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6) added++;
  }
  return d;
}

export function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
