import { escapeHtml } from "@/lib/email/escapeHtml";
import { wrapBrandedEmail, type BrandedEmailFooterContact } from "@/lib/email/templates/brandedEmailShell";
import {
  renderOrderEmailCtas,
  renderOrderEmailProductName,
  renderOrderEmailSkuLine,
  type OrderEmailLineItem,
} from "@/lib/email/templates/orderEmailBlocks";

export type PickupOrderRequestTemplateInput = {
  locale: "es" | "en";
  customerName: string;
  orderNumber: string;
  orderDate: string;
  items: OrderEmailLineItem[];
  amountSubtotal: number;
  amountDiscount: number;
  merchandiseTotal: number;
  /** Dirección de la tienda donde se recoge la orden. */
  pickupAddressLines: string[];
  orderLookupUrl: string;
  profileOrdersUrl?: string | null;
  footerContact?: BrandedEmailFooterContact;
};

function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(value);
}

function copy(locale: "es" | "en") {
  if (locale === "en") {
    return {
      preheader: (orderNumber: string) =>
        `We received your store pickup order ${orderNumber}. It is pending confirmation.`,
      subject: (orderNumber: string) =>
        `Pickup order received — ${orderNumber}`,
      bannerSubtitle: "Store pickup order received",
      intro: (name: string) =>
        `Hi ${name}, we registered your pickup order. It is now pending confirmation: our team will verify availability and confirm what is ready for you.`,
      orderNumberLabel: "Order number",
      orderDateLabel: "Date",
      summaryTitle: "Requested items",
      qtyLabel: "Qty",
      subtotal: "Subtotal",
      discount: "Discount",
      merchandiseTotal: "Total",
      paymentNote:
        "You have not been charged. Payment is made after we confirm your order, with the payment method you prefer.",
      pickupTitle: "Pickup location",
      nextStepsTitle: "What happens next?",
      nextStepsBody:
        "We will confirm the items we have available. Once your order shows as ready for pickup in your account, you can come to the store with your order number and pay there or with the method you prefer.",
      ctaPrimary: "Track my order",
      ctaSecondary: "View in my account",
    };
  }

  return {
    preheader: (orderNumber: string) =>
      `Recibimos tu orden de recogida en tienda ${orderNumber}. Está pendiente de confirmación.`,
    subject: (orderNumber: string) =>
      `Orden de recogida recibida — ${orderNumber}`,
    bannerSubtitle: "Orden de recogida en tienda recibida",
    intro: (name: string) =>
      `Hola ${name}, registramos tu orden de recogida en tienda. Quedó pendiente de confirmación: nuestro equipo verificará la disponibilidad y te confirmará lo que hay para ti.`,
    orderNumberLabel: "Nº de pedido",
    orderDateLabel: "Fecha",
    summaryTitle: "Productos solicitados",
    qtyLabel: "Cant.",
    subtotal: "Subtotal",
    discount: "Descuento",
    merchandiseTotal: "Total",
    paymentNote:
      "No se te hizo ningún cargo. El pago se realiza después de que confirmemos tu orden, con el método que prefieras.",
    pickupTitle: "Lugar de recogida",
    nextStepsTitle: "¿Qué sigue ahora?",
    nextStepsBody:
      "Te confirmaremos los productos que tenemos disponibles. Cuando tu orden aparezca como lista para recoger en tu cuenta, puedes venir a la tienda con tu número de orden y pagar ahí o con el método que prefieras.",
    ctaPrimary: "Consultar mi orden",
    ctaSecondary: "Ver en mi cuenta",
  };
}

function renderItemsTable(
  items: OrderEmailLineItem[],
  qtyLabel: string,
): string {
  return items
    .map((item) => {
      const nameBlock = renderOrderEmailProductName(
        item.productName,
        "Producto",
        item.productUrl,
      );
      const sku = item.productSku?.trim();
      const skuLine = sku ? renderOrderEmailSkuLine(sku) : "";
      const qty = String(item.quantity);
      const unit = formatUsd(item.unitPrice);
      const total = formatUsd(item.totalPrice);
      return `<tr>
        <td style="padding:14px 0;border-bottom:1px solid #eef2f7;vertical-align:top;">
          ${nameBlock}${skuLine}
          <div style="font-size:12px;color:#6b7280;margin-top:4px;">${escapeHtml(qtyLabel)}: ${qty} · ${escapeHtml(unit)}</div>
        </td>
        <td style="padding:14px 0;border-bottom:1px solid #eef2f7;vertical-align:top;text-align:right;font-size:14px;font-weight:600;color:#0f172a;">${escapeHtml(total)}</td>
      </tr>`;
    })
    .join("");
}

function renderAddress(lines: string[]): string {
  if (lines.length === 0) {
    return `<p style="margin:0;font-size:14px;line-height:1.6;color:#6b7280;">—</p>`;
  }
  return lines
    .map(
      (line) =>
        `<div style="font-size:14px;line-height:1.6;color:#374151;">${escapeHtml(line)}</div>`,
    )
    .join("");
}

export function renderPickupOrderRequestEmailSubject(
  input: Pick<PickupOrderRequestTemplateInput, "locale" | "orderNumber">,
): string {
  return copy(input.locale).subject(input.orderNumber);
}

export function renderPickupOrderRequestEmailTemplate(
  input: PickupOrderRequestTemplateInput,
): string {
  const t = copy(input.locale);
  const safeOrderNumber = escapeHtml(input.orderNumber);
  const safeDate = escapeHtml(input.orderDate);

  const discountRow =
    input.amountDiscount > 0
      ? `<tr>
          <td style="padding:6px 0;font-size:14px;color:#6b7280;">${escapeHtml(t.discount)}</td>
          <td style="padding:6px 0;font-size:14px;font-weight:600;color:#374151;text-align:right;">−${escapeHtml(formatUsd(input.amountDiscount))}</td>
        </tr>`
      : "";

  const bodyHtml = `
    <p style="margin:0 0 20px 0;font-size:15px;line-height:1.65;color:#4b5563;">${escapeHtml(t.intro(input.customerName.trim() || "Cliente"))}</p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e6ebf1;border-radius:10px;margin-bottom:22px;">
      <tr>
        <td style="padding:16px 18px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            <tr>
              <td style="font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#6b7280;">${escapeHtml(t.orderNumberLabel)}</td>
              <td style="font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#6b7280;text-align:right;">${escapeHtml(t.orderDateLabel)}</td>
            </tr>
            <tr>
              <td style="padding-top:6px;font-size:18px;font-weight:700;color:#0f172a;">${safeOrderNumber}</td>
              <td style="padding-top:6px;font-size:14px;font-weight:600;color:#374151;text-align:right;">${safeDate}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <div style="font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6b7280;margin-bottom:10px;">${escapeHtml(t.summaryTitle)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
      ${renderItemsTable(input.items, t.qtyLabel)}
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:8px;margin-bottom:12px;">
      <tr>
        <td style="padding:6px 0;font-size:14px;color:#6b7280;">${escapeHtml(t.subtotal)}</td>
        <td style="padding:6px 0;font-size:14px;font-weight:600;color:#374151;text-align:right;">${escapeHtml(formatUsd(input.amountSubtotal))}</td>
      </tr>
      ${discountRow}
      <tr><td colspan="2" style="padding-top:8px;border-top:1px solid #e6ebf1;"></td></tr>
      <tr>
        <td style="padding:6px 0;font-size:16px;font-weight:700;color:#0f172a;">${escapeHtml(t.merchandiseTotal)}</td>
        <td style="padding:6px 0;font-size:16px;font-weight:700;color:#0f172a;text-align:right;">${escapeHtml(formatUsd(input.merchandiseTotal))}</td>
      </tr>
    </table>
    <p style="margin:0 0 22px 0;font-size:13px;line-height:1.6;color:#6b7280;">${escapeHtml(t.paymentNote)}</p>

    <div style="font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6b7280;margin-bottom:10px;">${escapeHtml(t.pickupTitle)}</div>
    <div style="margin-bottom:22px;">${renderAddress(input.pickupAddressLines)}</div>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#e8f1fb" style="background:#e8f1fb;background-color:#e8f1fb;border:1px solid #b7d2f0;border-radius:16px;overflow:hidden;margin-bottom:24px;">
      <tr>
        <td style="padding:16px 18px;background:#e8f1fb;background-color:#e8f1fb;border-radius:16px;">
          <div style="font-size:14px;font-weight:700;color:#357fd2;margin-bottom:6px;">${escapeHtml(t.nextStepsTitle)}</div>
          <div style="font-size:14px;line-height:1.6;color:#374151;">${escapeHtml(t.nextStepsBody)}</div>
        </td>
      </tr>
    </table>

    ${renderOrderEmailCtas({
      orderLookupUrl: input.orderLookupUrl,
      ctaPrimary: t.ctaPrimary,
      profileOrdersUrl: input.profileOrdersUrl,
      ctaSecondary: t.ctaSecondary,
    })}
  `;

  return wrapBrandedEmail({
    locale: input.locale,
    title: t.subject(input.orderNumber),
    bannerSubtitle: t.bannerSubtitle,
    preheader: t.preheader(input.orderNumber),
    bodyHtml,
    footerContact: input.footerContact,
  });
}
