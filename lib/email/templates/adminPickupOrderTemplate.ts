import type { Locale } from "@/components/i18n/translations";
import { escapeHtml, renderSkuValueForEmailHtml } from "@/lib/email/escapeHtml";
import { EMAIL_BRAND_NAME } from "@/lib/email/email-brand";

export type AdminPickupOrderItem = {
  productName: string;
  productSku: string | null;
  quantity: number;
  totalPrice: string;
};

export type AdminPickupOrderTemplateInput = {
  locale: Locale;
  orderNumber: string;
  orderId: string;
  customerName: string;
  customerEmail: string;
  totalAmount: string;
  items: AdminPickupOrderItem[];
  adminOrdersUrl: string;
};

function copy(locale: Locale) {
  if (locale === "en") {
    return {
      lang: "en",
      actionRequired: "Action required",
      bannerTitle: "New store pickup order",
      alertSystem: "Order alerts",
      orderLabel: "Order",
      totalLabel: "Total (unpaid)",
      customerPrefix: "Company",
      bodyText:
        "A company account submitted a <strong>store pickup order</strong> from Miami. It is <strong>pending confirmation</strong> and no payment was taken. Review availability, confirm the order in the admin panel, and the company will pay afterwards with the method they prefer.",
      itemsTitle: "Requested products",
      colProduct: "Product",
      colSku: "SKU",
      colQty: "Qty",
      colTotal: "Total",
      ctaLabel: "View order in admin panel",
      footer: "Internal automated email — do not reply to this message.",
    };
  }
  return {
    lang: "es",
    actionRequired: "Acción requerida",
    bannerTitle: "Nueva orden de recogida en tienda",
    alertSystem: "Sistema de alertas",
    orderLabel: "Pedido",
    totalLabel: "Total (sin pagar)",
    customerPrefix: "Compañía",
    bodyText:
      "Una cuenta de compañía envió una <strong>orden de recogida en tienda</strong> (Miami). Quedó <strong>pendiente de confirmación</strong> y no se hizo ningún cobro. Revisa la disponibilidad, confirma la orden en el panel admin y la compañía pagará después con el método que prefiera.",
    itemsTitle: "Productos solicitados",
    colProduct: "Producto",
    colSku: "SKU",
    colQty: "Cant.",
    colTotal: "Total",
    ctaLabel: "Ir al pedido en el panel admin",
    footer: "Correo automático interno — no respondas a este mensaje.",
  };
}

function formatItemRows(items: AdminPickupOrderItem[]): string {
  return items
    .map((item) => {
      const displaySku = item.productSku
        ? renderSkuValueForEmailHtml(item.productSku, {
            color: "#374151",
            fontSize: "12px",
          })
        : `<span style="color:#9ca3af;font-size:11px;">—</span>`;
      return `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e6ebf1;font-size:13px;color:#0f172a;">
          ${escapeHtml(item.productName)}
        </td>
        <td style="padding:10px 12px;border-bottom:1px solid #e6ebf1;text-align:center;">
          ${displaySku}
        </td>
        <td style="padding:10px 12px;border-bottom:1px solid #e6ebf1;font-size:13px;color:#0f172a;text-align:center;">${item.quantity}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e6ebf1;font-size:13px;font-weight:600;color:#0f172a;text-align:right;">${escapeHtml(item.totalPrice)}</td>
      </tr>`;
    })
    .join("");
}

export function renderAdminPickupOrderEmailSubject(
  input: Pick<AdminPickupOrderTemplateInput, "locale" | "orderNumber">,
): string {
  const c = copy(input.locale);
  return `${c.bannerTitle} — ${input.orderNumber}`;
}

export function renderAdminPickupOrderEmail(
  input: AdminPickupOrderTemplateInput,
): string {
  const c = copy(input.locale);
  const brand = escapeHtml(EMAIL_BRAND_NAME);
  const orderNumber = escapeHtml(input.orderNumber);
  const customerName = escapeHtml(input.customerName || (input.locale === "en" ? "Customer" : "Cliente"));
  const customerEmail = escapeHtml(input.customerEmail);
  const totalAmount = escapeHtml(input.totalAmount);
  const adminUrl = escapeHtml(input.adminOrdersUrl);
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="${c.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(c.bannerTitle)} — ${orderNumber}</title>
  </head>
  <body style="margin:0;background:#f3f4f6;font-family:'Inter',system-ui,-apple-system,sans-serif;color:#0f172a;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
      <tr>
        <td align="center" style="padding:40px 16px;">
          <table width="600" cellpadding="0" cellspacing="0" role="presentation" style="background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 25px 70px rgba(15,23,42,.15);">
            <tr>
              <td align="center" bgcolor="#1d4ed8" style="padding:28px 40px;text-align:center;background-color:#1d4ed8;background:linear-gradient(120deg,#1e3a8a,#357fd2);">
                <p style="margin:0 0 6px;font-size:13px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#bfdbfe;">${escapeHtml(c.actionRequired)}</p>
                <h1 style="margin:0;color:#fff;font-size:22px;font-weight:700;">${escapeHtml(c.bannerTitle)}</h1>
                <p style="margin:6px 0 0;color:#dbeafe;font-size:13px;">${brand} · ${escapeHtml(c.alertSystem)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 36px;background:#eff6ff;border-bottom:2px solid #bfdbfe;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#1d4ed8;">${escapeHtml(c.orderLabel)}</td>
                    <td style="font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#1d4ed8;text-align:right;">${escapeHtml(c.totalLabel)}</td>
                  </tr>
                  <tr>
                    <td style="padding-top:4px;font-size:20px;font-weight:700;color:#0f172a;">${orderNumber}</td>
                    <td style="padding-top:4px;font-size:18px;font-weight:700;color:#0f172a;text-align:right;">${totalAmount}</td>
                  </tr>
                  <tr>
                    <td colspan="2" style="padding-top:8px;font-size:13px;color:#374151;">
                      ${escapeHtml(c.customerPrefix)}: <strong>${customerName}</strong> &lt;${customerEmail}&gt;
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 36px;">
                <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#374151;">
                  ${c.bodyText}
                </p>

                <div style="font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#1d4ed8;margin-bottom:10px;">${escapeHtml(c.itemsTitle)}</div>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #e6ebf1;border-radius:8px;overflow:hidden;">
                  <thead>
                    <tr style="background:#eff6ff;">
                      <th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#1d4ed8;">${escapeHtml(c.colProduct)}</th>
                      <th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#1d4ed8;">${escapeHtml(c.colSku)}</th>
                      <th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#1d4ed8;">${escapeHtml(c.colQty)}</th>
                      <th style="padding:8px 12px;text-align:right;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#1d4ed8;">${escapeHtml(c.colTotal)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${formatItemRows(input.items)}
                  </tbody>
                </table>

                <div style="text-align:center;margin:28px 0 8px;">
                  <a href="${adminUrl}" style="display:inline-block;padding:12px 28px;border-radius:10px;background:#357fd2;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">${escapeHtml(c.ctaLabel)}</a>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 36px;background:#f8fafc;border-top:1px solid #e6ebf1;text-align:center;">
                <p style="margin:0;font-size:12px;color:#6b7280;">${escapeHtml(c.footer)}</p>
                <p style="margin:6px 0 0;font-size:12px;color:#9ca3af;">© ${year} ${brand}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
