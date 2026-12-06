import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { embedImage, isImageEmbedConfigured } from "@/lib/chat/image-embed";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * RUTA DIAGNÓSTICA TEMPORAL (búsqueda por foto): embebe la imagen recibida
 * y devuelve los vecinos más cercanos del índice SIN umbral, con SKU,
 * marca, tipo y precio, para medir con datos el comportamiento real de las
 * consultas de cliente. Protegida por la service role key en cabecera;
 * responde 404 sin ella. Se retira al cerrar el diagnóstico.
 */
export async function POST(req: Request) {
  const key = req.headers.get("x-diag-key");
  if (!key || key !== process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!isImageEmbedConfigured()) {
    return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
  }

  const body = (await req.json().catch(() => null)) as {
    base64?: string;
    mimeType?: string;
    limit?: number;
  } | null;
  if (!body?.base64) {
    return NextResponse.json({ error: "BAD_BODY" }, { status: 400 });
  }

  const embedding = await embedImage({
    base64: body.base64,
    mimeType: body.mimeType ?? "image/jpeg",
  });
  if (!embedding) {
    return NextResponse.json({ error: "PROVIDER" }, { status: 502 });
  }

  const limit = Math.min(Math.max(body.limit ?? 60, 1), 200);
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("match_product_images", {
    p_embedding: `[${embedding.join(",")}]`,
    p_min_similarity: 0,
    p_limit: limit,
  });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as Array<{ product_id: string; similarity: number }>;
  const ids = rows.map((r) => String(r.product_id));
  const { data: products } = await admin
    .from("products")
    .select(
      "id, sku, name, price_client, brands(name), brand_types(name), categories(name)",
    )
    .in("id", ids);
  const byId = new Map<string, Record<string, unknown>>();
  for (const p of (products ?? []) as Array<Record<string, unknown>>) {
    byId.set(String(p.id), p);
  }

  const label = (v: unknown): string | null => {
    if (v && typeof v === "object" && "name" in v) {
      return String((v as { name: unknown }).name ?? "");
    }
    return null;
  };

  return NextResponse.json({
    count: rows.length,
    results: rows.map((r) => {
      const p = byId.get(String(r.product_id));
      return {
        similarity: Number(Number(r.similarity).toFixed(4)),
        sku: p?.sku ?? null,
        name: p?.name ?? null,
        price: p?.price_client ?? null,
        brand: p ? label(p.brands) : null,
        type: p ? label(p.brand_types) : null,
        category: p ? label(p.categories) : null,
      };
    }),
  });
}
