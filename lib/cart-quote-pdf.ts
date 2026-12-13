import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import type { CartQuoteDocument } from "@/modules/commerce/cart-quote.service";

/**
 * PDF de la cotización del carrito: membrete de Global Computers USA,
 * detalle por producto, subtotal, descuento, envío, impuesto y total como
 * números fijos ya calculados en el servidor, y la nota de retención de
 * fondos (la misma redacción del aviso junto al botón de compra).
 */

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 48;
const CONTENT_W = PAGE_W - MARGIN * 2;
const RIGHT = PAGE_W - MARGIN;

const BLUE = rgb(0.208, 0.498, 0.824); // #357fd2, azul de la tienda
const INK = rgb(0.1, 0.11, 0.13);
const GRAY = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.85, 0.85, 0.86);
const HEAD_BG = rgb(0.933, 0.953, 0.976);

const COMPANY_ADDRESS = "11629 SW 216th St, Miami, FL 33170";
const COMPANY_PHONE = "786-395-1076";

/** Caracteres fuera de WinAnsi que pdf-lib no puede codificar con Helvetica. */
const WINANSI_EXTRA = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030,
  0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022,
  0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
]);

function sanitizePdfText(text: string): string {
  return text
    .replace(/→/g, "-")
    .replace(/−/g, "-")
    .replace(/✓/g, "")
    .split("")
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      if (code >= 0x20 && code <= 0x7e) return true;
      if (code >= 0xa0 && code <= 0xff) return true;
      return WINANSI_EXTRA.has(code);
    })
    .join("");
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(value);
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines = 6,
): string[] {
  const words = sanitizePdfText(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

type QuoteStrings = {
  title: string;
  numberLabel: string;
  dateLabel: string;
  validUntilLabel: string;
  customerLabel: string;
  tierNote: string;
  colProduct: string;
  colQty: string;
  colUnit: string;
  colAmount: string;
  subtotal: string;
  discount: string;
  shipping: string;
  shippingFree: string;
  shippingPending: string;
  taxLabel: string;
  total: string;
  notesTitle: string;
  holdNotice: string;
  validityNote: string;
  shippingPendingNote: string;
  pageLabel: (page: number, total: number) => string;
  dateFormat: Intl.DateTimeFormat;
};

function stringsFor(quote: CartQuoteDocument): QuoteStrings {
  if (quote.locale === "en") {
    return {
      title: "QUOTE",
      numberLabel: "Quote no.",
      dateLabel: "Date",
      validUntilLabel: "Valid until",
      customerLabel: "Customer",
      tierNote:
        quote.tier === "business"
          ? "Business pricing applied."
          : "Customer pricing applied.",
      colProduct: "Product",
      colQty: "Qty",
      colUnit: "Unit price",
      colAmount: "Amount",
      subtotal: "Subtotal",
      discount: "Discount",
      shipping: "Shipping",
      shippingFree: "Free",
      shippingPending: "To be quoted",
      taxLabel: `Tax (Florida ${(quote.taxRate * 100).toFixed(0)}%)`,
      total: "TOTAL",
      notesTitle: "Notes",
      holdNotice:
        "At checkout, your card receives only a temporary hold for the amount, not a charge. The charge is made only when we confirm availability and ship your order. If your order cannot be completed, the hold is released and you pay nothing.",
      validityNote:
        "This quote is valid until the date shown. Prices reflect your profile at the time it was generated, and availability is confirmed when the order is processed.",
      shippingPendingNote:
        "Shipping for this order is quoted separately and is not included in the total.",
      pageLabel: (page, total) => `Page ${page} of ${total}`,
      dateFormat: new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
    };
  }
  return {
    title: "COTIZACIÓN",
    numberLabel: "N.º de cotización",
    dateLabel: "Fecha",
    validUntilLabel: "Vigente hasta",
    customerLabel: "Cliente",
    tierNote:
      quote.tier === "business"
        ? "Precios de compañía aplicados."
        : "Precios de cliente aplicados.",
    colProduct: "Producto",
    colQty: "Cant.",
    colUnit: "Precio unit.",
    colAmount: "Importe",
    subtotal: "Subtotal",
    discount: "Descuento",
    shipping: "Envío",
    shippingFree: "Gratis",
    shippingPending: "Por cotizar",
    taxLabel: `Impuestos (Florida ${(quote.taxRate * 100).toFixed(0)}%)`,
    total: "TOTAL",
    notesTitle: "Notas",
    holdNotice:
      "Al pagar, tu tarjeta recibe solo una retención temporal del monto, no un cobro. El cobro se realiza únicamente cuando confirmamos la disponibilidad y despachamos tu pedido. Si tu orden no puede completarse, la retención se libera y no pagas nada.",
    validityNote:
      "Esta cotización es válida hasta la fecha indicada. Los precios corresponden a su perfil al momento de generarla y la disponibilidad se confirma al procesar la orden.",
    shippingPendingNote:
      "El costo de envío de esta orden se cotiza por separado y no está incluido en el total.",
    pageLabel: (page, total) => `Página ${page} de ${total}`,
    dateFormat: new Intl.DateTimeFormat("es", {
      timeZone: "America/New_York",
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
  };
}

let logoBytesCache: Uint8Array | null | undefined;

async function loadLogoBytes(): Promise<Uint8Array | null> {
  if (logoBytesCache !== undefined) return logoBytesCache;
  try {
    const file = await readFile(
      path.join(process.cwd(), "public", "logos", "logo.png"),
    );
    logoBytesCache = new Uint8Array(file);
    return logoBytesCache;
  } catch {
    // En despliegues donde el asset no viaja con la función, se pide al CDN.
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(
      "https://www.globalcomputersusa.com/logos/logo.png",
      { signal: controller.signal },
    );
    clearTimeout(timeout);
    if (res.ok) {
      logoBytesCache = new Uint8Array(await res.arrayBuffer());
      return logoBytesCache;
    }
  } catch {
    // Sin logo: el membrete sale solo con texto.
  }
  logoBytesCache = null;
  return null;
}

export async function renderCartQuotePdf(
  quote: CartQuoteDocument,
): Promise<Uint8Array> {
  const s = stringsFor(quote);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let logo: PDFImage | null = null;
  const logoBytes = await loadLogoBytes();
  if (logoBytes) {
    try {
      logo = await doc.embedPng(logoBytes);
    } catch {
      logo = null;
    }
  }

  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  const text = (
    value: string,
    x: number,
    size: number,
    f: PDFFont = font,
    color = INK,
  ) => {
    page.drawText(sanitizePdfText(value), { x, y, size, font: f, color });
  };
  const textRight = (
    value: string,
    rightX: number,
    size: number,
    f: PDFFont = font,
    color = INK,
  ) => {
    const clean = sanitizePdfText(value);
    const w = f.widthOfTextAtSize(clean, size);
    page.drawText(clean, { x: rightX - w, y, size, font: f, color });
  };
  const hLine = (yPos: number, color = LINE) => {
    page.drawLine({
      start: { x: MARGIN, y: yPos },
      end: { x: RIGHT, y: yPos },
      thickness: 0.75,
      color,
    });
  };

  // ---------- Membrete ----------
  const headerTop = y;
  let nameX = MARGIN;
  if (logo) {
    const logoH = 40;
    const logoW = (logo.width / logo.height) * logoH;
    page.drawImage(logo, {
      x: MARGIN,
      y: headerTop - logoH + 8,
      width: logoW,
      height: logoH,
    });
    nameX = MARGIN + logoW + 10;
  }
  text("GLOBAL COMPUTERS USA", nameX, 16.5, bold);
  y = headerTop - 16;
  text(COMPANY_ADDRESS, nameX, 9.5, font, GRAY);
  y = headerTop - 29;
  text(`Tel. ${COMPANY_PHONE}`, nameX, 9.5, font, GRAY);

  // Bloque de la cotización a la derecha (se dibuja sobre el mismo renglón).
  y = headerTop;
  textRight(s.title, RIGHT, 15, bold, BLUE);
  y = headerTop - 16;
  textRight(
    `${s.numberLabel}: ${quote.quoteNumber}`,
    RIGHT,
    9.5,
    font,
    GRAY,
  );
  y = headerTop - 29;
  textRight(
    `${s.dateLabel}: ${s.dateFormat.format(quote.issuedAt)}`,
    RIGHT,
    9.5,
    font,
    GRAY,
  );
  y = headerTop - 42;
  textRight(
    `${s.validUntilLabel}: ${s.dateFormat.format(quote.validUntil)}`,
    RIGHT,
    9.5,
    font,
    GRAY,
  );

  y = headerTop - 58;
  hLine(y, BLUE);
  y -= 14;

  if (quote.customerName || quote.customerEmail) {
    const customer = [quote.customerName, quote.customerEmail]
      .filter(Boolean)
      .join(" · ");
    text(`${s.customerLabel}: ${customer}`, MARGIN, 10, font);
    y -= 13;
    text(s.tierNote, MARGIN, 9, font, GRAY);
    y -= 8;
  } else {
    text(s.tierNote, MARGIN, 9, font, GRAY);
    y -= 8;
  }

  // ---------- Tabla de productos ----------
  const COL = {
    product: MARGIN,
    qty: 330,
    unit: 372,
    amount: 452,
  };
  const drawTableHeader = () => {
    page.drawRectangle({
      x: MARGIN,
      y: y - 4,
      width: CONTENT_W,
      height: 19,
      color: HEAD_BG,
    });
    text(s.colProduct, COL.product + 4, 9, bold);
    textRight(s.colQty, COL.unit - 10, 9, bold);
    textRight(s.colUnit, COL.amount - 10, 9, bold);
    textRight(s.colAmount, RIGHT - 4, 9, bold);
    y -= 19;
  };
  const newPage = (withTableHeader: boolean) => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
    if (withTableHeader) drawTableHeader();
  };

  drawTableHeader();
  for (const line of quote.lines) {
    const nameLines = wrapText(line.name, font, 10, COL.qty - COL.product - 14, 3);
    const subText = line.variantLabel
      ? `SKU: ${line.sku} · ${line.variantLabel}`
      : `SKU: ${line.sku}`;
    const subLines = wrapText(subText, font, 8, COL.qty - COL.product - 14, 2);
    const rowH = 10 + nameLines.length * 12.5 + subLines.length * 10.5 + 5;
    if (y - rowH < 70) newPage(true);
    const rowTop = y;
    nameLines.forEach((lineText, idx) => {
      y = rowTop - 10 - idx * 12.5;
      text(lineText, COL.product + 4, 10);
    });
    const subStartY = rowTop - 10 - nameLines.length * 12.5;
    subLines.forEach((lineText, idx) => {
      y = subStartY - idx * 10.5;
      text(lineText, COL.product + 4, 8, font, GRAY);
    });
    y = rowTop - 10;
    textRight(String(line.qty), COL.unit - 10, 10);
    textRight(formatUsd(line.unitPrice), COL.amount - 10, 10);
    textRight(formatUsd(line.lineTotal), RIGHT - 4, 10, bold);
    y = rowTop - rowH + 4;
    hLine(y + 2);
    y -= 2;
  }

  // ---------- Totales ----------
  const totalsH = 5 * 15 + 26;
  if (y - totalsH < 150) newPage(false);
  y -= 8;
  const totalsX = 356;
  const totalRow = (
    label: string,
    value: string,
    f: PDFFont = font,
    size = 10,
    color = INK,
  ) => {
    text(label, totalsX, size, f, color);
    textRight(value, RIGHT - 4, size, f, color);
    y -= 15;
  };
  totalRow(s.subtotal, formatUsd(quote.subtotal));
  if (quote.discount > 0) {
    totalRow(s.discount, `-${formatUsd(quote.discount)}`);
  }
  if (quote.shipping === null) {
    totalRow(s.shipping, s.shippingPending);
  } else if (quote.shippingFree || quote.shipping === 0) {
    totalRow(
      s.shipping,
      quote.shippingFree ? s.shippingFree : formatUsd(0),
    );
  } else {
    totalRow(s.shipping, formatUsd(quote.shipping));
  }
  totalRow(s.taxLabel, formatUsd(quote.tax));
  hLine(y + 11);
  y -= 6;
  totalRow(s.total, formatUsd(quote.total), bold, 13);

  // ---------- Notas ----------
  y -= 10;
  text(s.notesTitle, MARGIN, 10, bold);
  y -= 13;
  const notes = [s.holdNotice, s.validityNote];
  if (quote.shipping === null) notes.push(s.shippingPendingNote);
  for (const note of notes) {
    const noteLines = wrapText(note, font, 8.5, CONTENT_W, 8);
    for (const lineText of noteLines) {
      if (y < 64) newPage(false);
      text(lineText, MARGIN, 8.5, font, GRAY);
      y -= 11.5;
    }
    y -= 4;
  }

  // ---------- Pie en todas las páginas ----------
  const pages = doc.getPages();
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN, y: 46 },
      end: { x: RIGHT, y: 46 },
      thickness: 0.75,
      color: LINE,
    });
    const footer = `Global Computers USA · ${COMPANY_ADDRESS} · Tel. ${COMPANY_PHONE}`;
    const cleanFooter = sanitizePdfText(footer);
    const fw = font.widthOfTextAtSize(cleanFooter, 8);
    p.drawText(cleanFooter, {
      x: (PAGE_W - fw) / 2,
      y: 34,
      size: 8,
      font,
      color: GRAY,
    });
    const pageLabel = sanitizePdfText(s.pageLabel(idx + 1, pages.length));
    const pw = font.widthOfTextAtSize(pageLabel, 8);
    p.drawText(pageLabel, {
      x: RIGHT - pw,
      y: 22,
      size: 8,
      font,
      color: GRAY,
    });
  });

  return doc.save();
}
