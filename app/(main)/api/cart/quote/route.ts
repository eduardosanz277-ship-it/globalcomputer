import { NextResponse } from "next/server";
import { z } from "zod";
import { renderCartQuotePdf } from "@/lib/cart-quote-pdf";
import { getServerLocale } from "@/lib/i18n/server-locale";
import {
  buildCartQuote,
  CartQuoteError,
} from "@/modules/commerce/cart-quote.service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        qty: z.number().int().min(1).max(999),
        variantSku: z.string().min(1).max(120).optional(),
      }),
    )
    .min(1)
    .max(100),
  locale: z.enum(["es", "en"]).optional(),
});

/**
 * Cotización formal en PDF del carrito actual: los precios se resuelven en
 * el servidor según el perfil de la sesión (compañía → precio de compañía;
 * cliente final e invitado → precio público) y el PDF sale con los importes
 * fijos. No crea ninguna orden ni toca el carrito.
 */
export async function POST(req: Request) {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos no válidos para generar la cotización." },
      { status: 400 },
    );
  }

  try {
    const locale = parsed.data.locale ?? (await getServerLocale());
    const quote = await buildCartQuote({
      items: parsed.data.items,
      locale,
    });
    const pdf = await renderCartQuotePdf(quote);
    const filename =
      locale === "en"
        ? `quote-${quote.quoteNumber}.pdf`
        : `cotizacion-${quote.quoteNumber}.pdf`;
    return new NextResponse(Buffer.from(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof CartQuoteError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("cart/quote POST:", error);
    return NextResponse.json(
      { error: "No se pudo generar la cotización." },
      { status: 500 },
    );
  }
}
