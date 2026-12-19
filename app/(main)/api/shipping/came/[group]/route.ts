import { NextResponse } from "next/server";
import {
  addBusinessDays,
  CAME_CARRIER_GROUPS,
  CAME_CARRIER_SERVICE_NAME,
  computeCameCarrierTotalCents,
  toIsoDate,
  type CameCarrierGroup,
  type CarrierRateItem,
} from "@/modules/shipping/came-carrier-rates";

export const dynamic = "force-dynamic";

/**
 * Callback del carrier service «CAME Calculado» de Shopify: un servicio
 * por grupo de envío CAME, cada uno adjunto solo a su perfil de entrega.
 * Shopify POSTea { rate: { items, currency, destination, ... } } y aquí
 * se devuelve la tarifa EXACTA de la tabla CAME (10% de paquetería al
 * centavo; flete por unidad con 15% menos desde la segunda unidad).
 * Sin este endpoint respondiendo, Shopify no ofrece envío para el grupo:
 * por eso la lógica es pura y sin dependencias externas.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ group: string }> },
) {
  const { group } = await params;
  if (!(CAME_CARRIER_GROUPS as readonly string[]).includes(group)) {
    return NextResponse.json({ rates: [] }, { status: 404 });
  }
  const g = group as CameCarrierGroup;

  let items: CarrierRateItem[] = [];
  let currency = "USD";
  try {
    const body = (await request.json()) as {
      rate?: { items?: CarrierRateItem[]; currency?: string };
    };
    items = Array.isArray(body?.rate?.items) ? body.rate.items : [];
    if (body?.rate?.currency) currency = String(body.rate.currency);
  } catch {
    return NextResponse.json({ rates: [] });
  }

  const totalCents = computeCameCarrierTotalCents(g, items);
  if (totalCents === null) {
    return NextResponse.json({ rates: [] });
  }

  const now = new Date();
  return NextResponse.json({
    rates: [
      {
        service_name: CAME_CARRIER_SERVICE_NAME[g],
        service_code: `CAME_${g.toUpperCase()}`,
        total_price: String(totalCents),
        currency,
        min_delivery_date: toIsoDate(addBusinessDays(now, 3)),
        max_delivery_date: toIsoDate(addBusinessDays(now, 10)),
      },
    ],
  });
}
