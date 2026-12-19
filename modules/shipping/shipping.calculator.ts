import { computeSiteOfferOnSubtotal } from "@/lib/site-offer-discount";
import { resolveCameShippingGroup } from "./came-shipping-groups";
import type { CameShippingGroup } from "./came-shipping-groups";
import type {
  ShippingFreeSurchargeBehavior,
  ShippingOverLimitAction,
  ShippingQuote,
  ShippingQuoteLineInput,
  ShippingQuoteLocale,
  ShippingQuoteOfferInput,
  ShippingRate,
  ShippingSettings,
} from "./shipping.types";

export function buildWhatsAppUrl(phone: string, message: string): string | null {
  const national = phone.replace(/\D/g, "");
  if (!national) return null;
  /** Código de país EE.UU./PR (+1): se antepone si el número guardado no lo trae. */
  const digits = national.startsWith("1") ? national : `1${national}`;
  const text = message.trim();
  const q = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${digits}${q}`;
}

function formatUsdPlain(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

function formatOfferPercentage(value: number): string {
  return Number.isInteger(value)
    ? value.toString()
    : value.toFixed(2).replace(/\.?0+$/, "");
}

const WHATSAPP_QUOTE_COPY: Record<
  ShippingQuoteLocale,
  {
    orderDetails: string;
    summary: string;
    subtotal: string;
    discount: (pct: string) => string;
    orderTotal: string;
    shippingPending: string;
    orderRef: (id: string) => string;
    closing: string;
  }
> = {
  es: {
    orderDetails: "Detalle del pedido",
    summary: "Resumen",
    subtotal: "Subtotal",
    discount: (pct) => `Descuento (${pct}%)`,
    orderTotal: "Total del pedido",
    shippingPending: "Envío: Pendiente de cotización",
    orderRef: (id) => `Pedido: ${id}`,
    closing: "Gracias. Quedo atento(a) a la cotización del envío.",
  },
  en: {
    orderDetails: "Order details",
    summary: "Summary",
    subtotal: "Subtotal",
    discount: (pct) => `Discount (${pct}%)`,
    orderTotal: "Order total",
    shippingPending: "Shipping: Pending quote",
    orderRef: (id) => `Order: ${id}`,
    closing: "Thank you. I look forward to receiving the shipping quote.",
  },
};

function resolveQuoteLocale(locale?: string | null): ShippingQuoteLocale {
  return locale === "en" ? "en" : "es";
}

/**
 * Mensaje WhatsApp: texto configurado en admin + desglose del pedido (según locale).
 */
export function buildWhatsAppQuoteMessage(
  configuredMessage: string,
  lines: ShippingQuoteLineInput[],
  subtotal: number,
  offer?: ShippingQuoteOfferInput | null,
  locale?: string | null,
  orderId?: string | null,
): string {
  const lang = resolveQuoteLocale(locale);
  const copy = WHATSAPP_QUOTE_COPY[lang];
  const intro = configuredMessage.trim();
  const detailLines = lines.filter(
    (line) =>
      Math.max(0, Math.floor(line.quantity)) > 0 &&
      Boolean(line.productName?.trim()) &&
      Number.isFinite(line.unitPrice),
  );

  if (detailLines.length === 0) {
    const withRef =
      orderId?.trim() && intro
        ? `${intro}\n\n${copy.orderRef(orderId.trim())}`
        : orderId?.trim()
          ? copy.orderRef(orderId.trim())
          : intro;
    return withRef;
  }

  const offerResult = computeSiteOfferOnSubtotal(subtotal, {
    offerAmount: offer?.offerAmount ?? 0,
    offerPercentage: offer?.offerPercentage ?? 0,
  });

  const productBlock = detailLines
    .map((line) => {
      const qty = Math.max(0, Math.floor(line.quantity));
      const unit = Math.max(0, Number(line.unitPrice) || 0);
      const lineTotal = roundMoney(unit * qty);
      const name = line.productName!.trim();
      return `• ${name}\n${qty} × ${formatUsdPlain(unit)} = ${formatUsdPlain(lineTotal)}`;
    })
    .join("\n\n");

  const summaryLines: string[] = [];
  if (orderId?.trim()) {
    summaryLines.push(copy.orderRef(orderId.trim()), "");
  }
  summaryLines.push(
    `${copy.subtotal}: ${formatUsdPlain(roundMoney(subtotal))}`,
  );
  if (offerResult.applies) {
    summaryLines.push(
      `${copy.discount(formatOfferPercentage(offer?.offerPercentage ?? 0))}: −${formatUsdPlain(offerResult.discountUsd)}`,
    );
  }
  summaryLines.push(
    `${copy.orderTotal}: ${formatUsdPlain(offerResult.totalAfterDiscountUsd)}`,
    copy.shippingPending,
  );

  const orderBlock = [
    "────────────────",
    copy.orderDetails,
    "",
    productBlock,
    "",
    "────────────────",
    copy.summary,
    "",
    ...summaryLines,
    "",
    copy.closing,
  ].join("\n");

  return intro ? `${intro}\n\n${orderBlock}` : orderBlock;
}

export function shouldRedirectToWhatsApp(
  subtotal: number,
  autoCalcMaxSubtotal: number,
): boolean {
  return subtotal > autoCalcMaxSubtotal;
}

/**
 * Audiencia de la cotización: el motor web con tope y cotización por
 * WhatsApp es la regla de las cuentas de compañía ("business"). El cliente
 * final ("client": invitado o cuenta de cliente, precios públicos) paga en
 * el checkout de Shopify, donde el envío es gratis desde este subtotal.
 */
export type ShippingQuoteAudience = "client" | "business";

/**
 * Subtotal desde el que el cliente final tiene envío gratis (regla de Jose,
 * 2026-12-05): espejo del umbral «Envío gratis» del checkout de Shopify.
 */
export const RETAIL_FREE_SHIPPING_MIN_SUBTOTAL = 149;

/**
 * Subtotal desde el que las cuentas de compañía tienen envío gratis
 * (regla de Jose, 2026-12-15: el margen de compañía es menor, así que
 * pagan su envío por debajo de este monto). Espejo del ajuste
 * «free_shipping_min_subtotal» con «free_shipping_enabled» activo en
 * shipping_settings, que es lo que aplica el motor; la constante solo
 * alimenta la nota motivadora del carrito.
 */
export const BUSINESS_FREE_SHIPPING_MIN_SUBTOTAL = 1000;

export function isFreeShipping(
  subtotal: number,
  enabled: boolean,
  minSubtotal: number,
): boolean {
  return enabled && subtotal >= minSubtotal;
}

/**
 * Busca la tarifa activa cuyo rango incluye `subtotal` (min <= subtotal <= max).
 * Las tarifas deben venir ya filtradas por `active` si aplica.
 */
export function findShippingRate(
  subtotal: number,
  rates: ShippingRate[],
): ShippingRate | null {
  if (!Number.isFinite(subtotal) || subtotal < 0) return null;
  const sorted = rates
    .slice()
    .sort((a, b) => a.minAmount - b.minAmount || a.sortOrder - b.sortOrder);
  return (
    sorted.find(
      (r) => subtotal >= r.minAmount && subtotal <= r.maxAmount,
    ) ?? null
  );
}

export function calculateShippingSurcharge(
  lines: ShippingQuoteLineInput[],
): {
  surchargesTotal: number;
  surchargeLines: ShippingQuote["surchargeLines"];
} {
  const surchargeLines: ShippingQuote["surchargeLines"] = [];
  let surchargesTotal = 0;

  for (const line of lines) {
    const qty = Math.max(0, Math.floor(line.quantity));
    if (qty <= 0) continue;
    if (line.shippingType !== "non_standard") continue;
    const unit = Math.max(0, Number(line.shippingSurchargePerUnit) || 0);
    if (unit <= 0) continue;
    const lineSurcharge = unit * qty;
    surchargesTotal += lineSurcharge;
    surchargeLines.push({
      productId: line.productId,
      quantity: qty,
      unitSurcharge: unit,
      lineSurcharge,
    });
  }

  return {
    surchargesTotal: roundMoney(surchargesTotal),
    surchargeLines,
  };
}

function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Tabla de envíos SOLO CAME (aprobada por Jose el 2026-12-19; las demás
 * marcas conservan su envío actual). Sin envío gratis en ningún producto
 * CAME, con la misma tarifa para compañía y público:
 * - Paquetería (productos normales y repuestos): 10% del monto de esos
 *   productos, mínimo $14.99, sin máximo, por pedido (sin descuento por
 *   unidades).
 * - Equipos de flete (motores, barreras, torniquetes y bolardos): tarifa
 *   POR UNIDAD con descuento por unidades dentro de cada grupo: la
 *   primera unidad paga su flete completo y de la segunda en adelante
 *   cada unidad paga 15% menos. Motores $69, barreras $299, torniquete
 *   sencillo $499, doble $799, de cintura $199, bolardos $499.
 * En pedidos mixtos, la porción NO CAME se calcula con el motor de siempre
 * sobre su propio subtotal (tramos de compañía y gratis desde $1,000, o
 * gratis de cliente final desde $149, según la audiencia).
 */
const CAME_FREIGHT_PER_UNIT: Partial<Record<CameShippingGroup, number>> = {
  motores: 69,
  barreras: 299,
  torniquete_sencillo: 499,
  torniquete_doble: 799,
  torniquete_cintura: 199,
  bolardos: 499,
};
/** De la segunda unidad en adelante, cada unidad paga 15% menos de flete. */
const CAME_EXTRA_UNIT_FACTOR = 0.85;
const CAME_PARCEL_RATE = 0.1;
const CAME_PARCEL_MIN = 14.99;

/** Flete de un grupo de equipo: 1ª unidad completa, extras al 85%. */
export function cameFreightForGroup(
  group: CameShippingGroup,
  totalQty: number,
): number {
  const fee = CAME_FREIGHT_PER_UNIT[group];
  if (!fee || totalQty <= 0) return 0;
  return roundMoney(fee + fee * CAME_EXTRA_UNIT_FACTOR * (totalQty - 1));
}

/** Ahorro por el descuento de unidades (15% desde la 2ª) en las líneas CAME. */
export function computeCameFreightSavings(
  lines: ShippingQuoteLineInput[],
): number {
  const freightQty = new Map<CameShippingGroup, number>();
  for (const line of lines) {
    const qty = Math.max(0, Math.floor(line.quantity));
    if (qty <= 0) continue;
    const group = resolveCameShippingGroup(line.brandSlug, line.sku);
    if (!group || group === "paqueteria") continue;
    freightQty.set(group, (freightQty.get(group) ?? 0) + qty);
  }
  let savings = 0;
  for (const [group, qty] of freightQty) {
    const fee = CAME_FREIGHT_PER_UNIT[group] ?? 0;
    if (qty > 1) savings += fee * (1 - CAME_EXTRA_UNIT_FACTOR) * (qty - 1);
  }
  return roundMoney(savings);
}

function isCameLine(line: ShippingQuoteLineInput): boolean {
  return line.brandSlug === "came";
}

function lineAmount(line: ShippingQuoteLineInput): number {
  const qty = Math.max(0, Math.floor(line.quantity));
  return (Number(line.unitPrice) || 0) * qty;
}

/** Cargo base de la porción CAME (sin recargos por producto). */
export function computeCameShippingBase(
  lines: ShippingQuoteLineInput[],
): number {
  let parcelAmount = 0;
  const freightQty = new Map<CameShippingGroup, number>();
  for (const line of lines) {
    const qty = Math.max(0, Math.floor(line.quantity));
    if (qty <= 0) continue;
    const group =
      resolveCameShippingGroup(line.brandSlug, line.sku) ?? "paqueteria";
    if (group === "paqueteria") {
      parcelAmount += lineAmount(line);
    } else {
      freightQty.set(group, (freightQty.get(group) ?? 0) + qty);
    }
  }
  let total = 0;
  for (const [group, qty] of freightQty) {
    total += cameFreightForGroup(group, qty);
  }
  if (parcelAmount > 0) {
    total += Math.max(
      CAME_PARCEL_MIN,
      roundMoney(parcelAmount * CAME_PARCEL_RATE),
    );
  }
  return roundMoney(total);
}

/**
 * Cotización con al menos una línea CAME: la porción CAME paga su tabla
 * siempre (nunca gratis) y la porción restante paga el motor histórico
 * calculado sobre SU subtotal, no sobre el total del pedido.
 */
function calculateCameSplit(
  input: CalculateShippingInput,
  cameLines: ShippingQuoteLineInput[],
  otherLines: ShippingQuoteLineInput[],
): ShippingQuote {
  const totalSubtotal = roundMoney(input.subtotal);
  const cameBase = computeCameShippingBase(cameLines);
  const cameSurcharges = calculateShippingSurcharge(cameLines);
  const cameAmount = roundMoney(cameLines.reduce((s, l) => s + lineAmount(l), 0));
  const otherSubtotal = roundMoney(Math.max(0, totalSubtotal - cameAmount));

  let baseRate = 0;
  let matchedRateId: string | null = null;
  let portionFree = false;
  let otherSurcharges: { total: number; lines: ShippingQuote["surchargeLines"] } =
    { total: 0, lines: [] };

  if (otherLines.length > 0) {
    portionFree =
      input.audience === "client"
        ? otherSubtotal >= RETAIL_FREE_SHIPPING_MIN_SUBTOTAL
        : isFreeShipping(
            otherSubtotal,
            input.settings.freeShippingEnabled,
            input.settings.freeShippingMinSubtotal,
          );
    const matched = portionFree
      ? null
      : findShippingRate(otherSubtotal, input.rates);
    if (!portionFree && !matched) {
      return {
        ...emptyQuote("no_rate", "shipping.quote.noRate"),
        subtotal: totalSubtotal,
      };
    }
    baseRate = portionFree ? 0 : (matched?.cost ?? 0);
    matchedRateId = matched?.id ?? null;
    const s = calculateShippingSurcharge(otherLines);
    otherSurcharges = applyFreeShippingSurchargeBehavior(
      s.surchargesTotal,
      s.surchargeLines,
      portionFree,
      input.settings.freeShippingSurchargeBehavior,
    );
  }

  const surchargesTotal = roundMoney(
    cameSurcharges.surchargesTotal + otherSurcharges.total,
  );
  const shippingTotal = roundMoney(cameBase + baseRate + surchargesTotal);
  const freeApplied = portionFree && shippingTotal === 0;

  return {
    status: "ok",
    subtotal: totalSubtotal,
    baseRate: roundMoney(cameBase + baseRate),
    surchargesTotal,
    shippingTotal,
    freeShippingApplied: freeApplied,
    requiresQuote: false,
    overLimitAction: null,
    whatsappUrl: null,
    matchedRateId,
    surchargeLines: [
      ...cameSurcharges.surchargeLines,
      ...otherSurcharges.lines,
    ],
    messageKey: freeApplied ? "shipping.quote.freeShippingApplied" : null,
    cameFreightSavings: computeCameFreightSavings(cameLines),
  };
}

export type CalculateShippingInput = {
  subtotal: number;
  lines: ShippingQuoteLineInput[];
  settings: Pick<
    ShippingSettings,
    | "autoCalcMaxSubtotal"
    | "overLimitAction"
    | "whatsappPhone"
    | "whatsappMessage"
    | "whatsappMessageEn"
    | "freeShippingEnabled"
    | "freeShippingMinSubtotal"
    | "freeShippingSurchargeBehavior"
  >;
  rates: ShippingRate[];
  /** Oferta del sitio para el desglose del mensaje WhatsApp. */
  offer?: ShippingQuoteOfferInput | null;
  /** Locale del cliente para el mensaje WhatsApp. */
  locale?: string | null;
  /**
   * Audiencia de la cotización. Sin indicar (o "business") se aplica el
   * motor histórico completo: tramos, recargos y tope con cotización por
   * WhatsApp. Con "client" (cliente final) nunca hay cotización manual y
   * desde RETAIL_FREE_SHIPPING_MIN_SUBTOTAL el envío es gratis.
   */
  audience?: ShippingQuoteAudience;
};

/**
 * Motor de cotización de envío (sin peso/dimensiones).
 * Usa subtotal de mercancía y tarifas por rango + recargos no estándar.
 */
export function calculateShipping(input: CalculateShippingInput): ShippingQuote {
  const subtotal = Number(input.subtotal);
  if (!Number.isFinite(subtotal) || subtotal < 0) {
    return emptyQuote("invalid", "shipping.quote.invalidSubtotal");
  }

  const {
    autoCalcMaxSubtotal,
    overLimitAction,
    whatsappPhone,
    whatsappMessage,
    whatsappMessageEn,
    freeShippingEnabled,
    freeShippingMinSubtotal,
    freeShippingSurchargeBehavior,
  } = input.settings;

  const cameLines = input.lines.filter(isCameLine);
  const otherLines = input.lines.filter((l) => !isCameLine(l));

  /**
   * Cliente final (orden de Jose, 2026-12-05): nada de cotización manual.
   * Desde el umbral el envío es gratis, como en el checkout de Shopify, y
   * por debajo manda la estimación normal de tramos de más abajo.
   * Con líneas CAME el atajo no aplica: la porción CAME nunca es gratis
   * (tabla CAME del 2026-12-19) y manda el cálculo dividido de abajo.
   */
  if (
    input.audience === "client" &&
    cameLines.length === 0 &&
    subtotal >= RETAIL_FREE_SHIPPING_MIN_SUBTOTAL
  ) {
    return {
      status: "ok",
      subtotal: roundMoney(subtotal),
      baseRate: 0,
      surchargesTotal: 0,
      shippingTotal: 0,
      freeShippingApplied: true,
      requiresQuote: false,
      overLimitAction: null,
      whatsappUrl: null,
      matchedRateId: null,
      surchargeLines: [],
      messageKey: "shipping.quote.freeShippingApplied",
    };
  }

  if (
    input.audience !== "client" &&
    shouldRedirectToWhatsApp(subtotal, autoCalcMaxSubtotal)
  ) {
    const action: ShippingOverLimitAction = overLimitAction;
    const lang = resolveQuoteLocale(input.locale);
    const intro =
      lang === "en"
        ? whatsappMessageEn.trim() || whatsappMessage
        : whatsappMessage;
    const message = buildWhatsAppQuoteMessage(
      intro,
      input.lines,
      subtotal,
      input.offer,
      lang,
    );
    const whatsappUrl =
      action === "whatsapp" ? buildWhatsAppUrl(whatsappPhone, message) : null;
    return {
      status: "requires_quote",
      subtotal: roundMoney(subtotal),
      baseRate: 0,
      surchargesTotal: 0,
      shippingTotal: 0,
      freeShippingApplied: false,
      requiresQuote: true,
      overLimitAction: action,
      whatsappUrl,
      matchedRateId: null,
      surchargeLines: [],
      messageKey: "shipping.quote.requiresQuote",
    };
  }

  /**
   * Pedido con productos CAME (tras el tope de cotización manual de
   * compañía, que se sigue evaluando sobre el total): la porción CAME
   * paga su tabla y la porción no CAME paga el motor histórico sobre su
   * propio subtotal.
   */
  if (cameLines.length > 0) {
    return calculateCameSplit(input, cameLines, otherLines);
  }

  const free = isFreeShipping(
    subtotal,
    freeShippingEnabled,
    freeShippingMinSubtotal,
  );

  const matched = findShippingRate(subtotal, input.rates);
  if (!free && !matched) {
    return {
      ...emptyQuote("no_rate", "shipping.quote.noRate"),
      subtotal: roundMoney(subtotal),
    };
  }

  const baseRate = free ? 0 : (matched?.cost ?? 0);
  const { surchargesTotal, surchargeLines } = calculateShippingSurcharge(
    input.lines,
  );

  const effectiveSurcharges = applyFreeShippingSurchargeBehavior(
    surchargesTotal,
    surchargeLines,
    free,
    freeShippingSurchargeBehavior,
  );

  const shippingTotal = roundMoney(baseRate + effectiveSurcharges.total);

  return {
    status: "ok",
    subtotal: roundMoney(subtotal),
    baseRate: roundMoney(baseRate),
    surchargesTotal: effectiveSurcharges.total,
    shippingTotal,
    freeShippingApplied: free,
    requiresQuote: false,
    overLimitAction: null,
    whatsappUrl: null,
    matchedRateId: matched?.id ?? null,
    surchargeLines: effectiveSurcharges.lines,
    messageKey: free ? "shipping.quote.freeShippingApplied" : null,
  };
}

function applyFreeShippingSurchargeBehavior(
  surchargesTotal: number,
  surchargeLines: ShippingQuote["surchargeLines"],
  free: boolean,
  behavior: ShippingFreeSurchargeBehavior,
): { total: number; lines: ShippingQuote["surchargeLines"] } {
  if (!free) {
    return { total: surchargesTotal, lines: surchargeLines };
  }
  if (behavior === "waive_surcharges") {
    return { total: 0, lines: [] };
  }
  return { total: surchargesTotal, lines: surchargeLines };
}

function emptyQuote(
  status: ShippingQuote["status"],
  messageKey: string,
): ShippingQuote {
  return {
    status,
    subtotal: 0,
    baseRate: 0,
    surchargesTotal: 0,
    shippingTotal: 0,
    freeShippingApplied: false,
    requiresQuote: status === "requires_quote",
    overLimitAction: null,
    whatsappUrl: null,
    matchedRateId: null,
    surchargeLines: [],
    messageKey,
  };
}

/** Detecta solapamiento entre un rango candidato y tarifas existentes. */
export function rangesOverlap(
  aMin: number,
  aMax: number,
  bMin: number,
  bMax: number,
): boolean {
  return aMin <= bMax && bMin <= aMax;
}

export function findOverlappingRate(
  candidate: { minAmount: number; maxAmount: number },
  rates: ShippingRate[],
  excludeId?: string,
): ShippingRate | null {
  return (
    rates.find((r) => {
      if (excludeId && r.id === excludeId) return false;
      return rangesOverlap(
        candidate.minAmount,
        candidate.maxAmount,
        r.minAmount,
        r.maxAmount,
      );
    }) ?? null
  );
}
