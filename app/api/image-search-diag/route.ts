import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { embedImage } from "@/lib/chat/image-embed";

/**
 * RUTA DIAGNÓSTICA TEMPORAL (2026-12-06): devuelve los vecinos crudos
 * de una foto sin umbrales y la similitud exacta contra SKU objetivo,
 * para medir por vista los casos reales de Jose (videoportero en la
 * mano, caja turret en la mano). Protegida por token en
 * IMAGE_SEARCH_DIAG_TOKEN; sin token configurado responde 404. Se
 * retira al cerrar el diagnóstico, igual que la anterior.
 */
export const dynamic = "force-dynamic";
export const revalidate = 0;

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export async function POST(req: Request) {
  const token = process.env.IMAGE_SEARCH_DIAG_TOKEN?.trim();
  if (!token || req.headers.get("x-diag-token") !== token) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("photo");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "photo requerida" }, { status: 400 });
  }
  const targetsRaw = String(form?.get("targets") ?? "");
  const targetSkus = targetsRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);

  const buffer = Buffer.from(await file.arrayBuffer());
  const embedding = await embedImage({
    base64: buffer.toString("base64"),
    mimeType: file.type || "image/jpeg",
  });
  if (!embedding) {
    return NextResponse.json({ embeddingOk: false });
  }

  const admin = createSupabaseAdminClient();
  const { data: rows, error } = await admin.rpc("match_product_images", {
    p_embedding: `[${embedding.join(",")}]`,
    p_min_similarity: 0.05,
    p_limit: 100,
  });
  if (error) {
    return NextResponse.json(
      { embeddingOk: true, rpcError: error.message },
      { status: 500 },
    );
  }
  const matches = (rows ?? []) as Array<{
    product_id: string;
    similarity: number;
  }>;

  const ids = matches.map((m) => m.product_id);
  const info = new Map<string, { sku: string; name: string; brand: string }>();
  if (ids.length > 0) {
    const { data: products } = await admin
      .from("products")
      .select("id, sku, name, brands(name)")
      .in("id", ids);
    for (const p of (products ?? []) as Array<Record<string, unknown>>) {
      const brand = p.brands as { name?: string } | null;
      info.set(String(p.id), {
        sku: String(p.sku ?? ""),
        name: String(p.name ?? ""),
        brand: String(brand?.name ?? ""),
      });
    }
  }

  const top = matches.slice(0, 30).map((m, i) => ({
    rank: i + 1,
    similarity: Number(Number(m.similarity).toFixed(4)),
    sku: info.get(m.product_id)?.sku ?? m.product_id,
    brand: info.get(m.product_id)?.brand ?? "",
    name: (info.get(m.product_id)?.name ?? "").slice(0, 80),
  }));

  const targets: Array<{ sku: string; similarity: number | null }> = [];
  if (targetSkus.length > 0) {
    const { data: targetProducts } = await admin
      .from("products")
      .select("id, sku")
      .in("sku", targetSkus);
    const idBySku = new Map(
      ((targetProducts ?? []) as Array<Record<string, unknown>>).map((p) => [
        String(p.sku),
        String(p.id),
      ]),
    );
    for (const sku of targetSkus) {
      const pid = idBySku.get(sku);
      if (!pid) {
        targets.push({ sku, similarity: null });
        continue;
      }
      const inTop = matches.find((m) => m.product_id === pid);
      if (inTop) {
        targets.push({ sku, similarity: Number(Number(inTop.similarity).toFixed(4)) });
        continue;
      }
      const { data: embRows } = await admin
        .from("product_image_embeddings")
        .select("embedding")
        .eq("product_id", pid)
        .limit(1);
      const raw = (embRows?.[0] as { embedding?: unknown } | undefined)
        ?.embedding;
      if (typeof raw === "string") {
        const vec = JSON.parse(raw) as number[];
        targets.push({
          sku,
          similarity: Number(cosine(embedding, vec).toFixed(4)),
        });
      } else if (Array.isArray(raw)) {
        targets.push({
          sku,
          similarity: Number(cosine(embedding, raw as number[]).toFixed(4)),
        });
      } else {
        targets.push({ sku, similarity: null });
      }
    }
  }

  return NextResponse.json({ embeddingOk: true, top, targets });
}
