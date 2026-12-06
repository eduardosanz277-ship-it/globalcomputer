/**
 * Indexación de embeddings de imagen para la búsqueda por foto (fase 2).
 *
 * Recorre los productos ACTIVOS del catálogo, toma su foto principal y
 * guarda su embedding en `product_image_embeddings` (pgvector). Es
 * re-ejecutable y por lotes: los productos cuya foto y modelo no
 * cambiaron se saltan solos.
 *
 * Uso:
 *   node scripts/index-product-images.mjs [--limit 60] [--offset 0]
 *
 * Requiere:
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   y UNA clave de proveedor de embeddings de imagen:
 *   VOYAGE_API_KEY (Voyage, voyage-multimodal-3) o
 *   JINA_API_KEY (Jina, jina-clip-v2). Modelo forzable: IMAGE_EMBED_MODEL.
 *   La tabla y la función match_product_images viven en la migración
 *   20261206020000_product_image_embeddings.sql.
 */

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

const root = process.cwd();
for (const name of [".env.production.local", ".env.local", ".env"]) {
  const path = resolve(root, name);
  if (existsSync(path)) dotenv.config({ path });
}

const DIMENSIONS = 1024;

function providerConfig() {
  if (process.env.VOYAGE_API_KEY?.trim()) {
    return {
      name: "voyage",
      key: process.env.VOYAGE_API_KEY.trim(),
      model: process.env.IMAGE_EMBED_MODEL?.trim() || "voyage-multimodal-3",
    };
  }
  if (process.env.JINA_API_KEY?.trim()) {
    return {
      name: "jina",
      key: process.env.JINA_API_KEY.trim(),
      model: process.env.IMAGE_EMBED_MODEL?.trim() || "jina-clip-v2",
    };
  }
  return null;
}

async function embedImageUrl(provider, imageUrl) {
  if (provider.name === "voyage") {
    const res = await fetch("https://api.voyageai.com/v1/multimodalembeddings", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${provider.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: provider.model,
        inputs: [{ content: [{ type: "image_url", image_url: imageUrl }] }],
        input_type: "document",
      }),
    });
    if (!res.ok) throw new Error(`Voyage ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = await res.json();
    return json?.data?.[0]?.embedding ?? null;
  }
  const res = await fetch("https://api.jina.ai/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${provider.key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: provider.model,
      input: [{ image: imageUrl }],
    }),
  });
  if (!res.ok) throw new Error(`Jina ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  return json?.data?.[0]?.embedding ?? null;
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (name, fallback) => {
    const idx = args.indexOf(`--${name}`);
    return idx >= 0 ? Number(args[idx + 1]) : fallback;
  };
  const limit = getArg("limit", 60);
  const offset = getArg("offset", 0);

  const provider = providerConfig();
  if (!provider) {
    console.error(
      "[index-product-images] BLOQUEADOR: no hay clave de proveedor de embeddings de imagen " +
        "(VOYAGE_API_KEY o JINA_API_KEY). Fotos indexadas en esta corrida: 0.",
    );
    process.exit(2);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error("[index-product-images] Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.");
    process.exit(1);
  }
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: products, error } = await supabase
    .from("products")
    .select("id, sku")
    .eq("active", true)
    .order("created_at", { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) {
    console.error("[index-product-images] error leyendo productos:", error.message);
    process.exit(1);
  }

  let indexed = 0;
  let skipped = 0;
  let failed = 0;
  let noPhoto = 0;

  for (const product of products ?? []) {
    const { data: images } = await supabase
      .from("product_images")
      .select("url, is_primary, sort_order")
      .eq("product_id", product.id)
      .order("is_primary", { ascending: false })
      .order("sort_order", { ascending: true })
      .limit(1);
    const imageUrl = images?.[0]?.url ?? null;
    if (!imageUrl) {
      noPhoto += 1;
      continue;
    }

    const { data: existing } = await supabase
      .from("product_image_embeddings")
      .select("model, source_image_url")
      .eq("product_id", product.id)
      .maybeSingle();
    if (
      existing &&
      existing.model === provider.model &&
      existing.source_image_url === imageUrl
    ) {
      skipped += 1;
      continue;
    }

    try {
      const embedding = await embedImageUrl(provider, imageUrl);
      if (!Array.isArray(embedding) || embedding.length !== DIMENSIONS) {
        throw new Error(`embedding inválido (${embedding?.length ?? 0} dims)`);
      }
      const { error: upsertError } = await supabase
        .from("product_image_embeddings")
        .upsert({
          product_id: product.id,
          embedding: `[${embedding.join(",")}]`,
          model: provider.model,
          source_image_url: imageUrl,
          updated_at: new Date().toISOString(),
        });
      if (upsertError) throw new Error(upsertError.message);
      indexed += 1;
      console.log(`[index-product-images] ${product.sku} indexado`);
    } catch (err) {
      failed += 1;
      console.error(`[index-product-images] ${product.sku} falló: ${err.message}`);
    }
  }

  console.log(
    `[index-product-images] lote offset=${offset} limit=${limit}: ` +
      `indexados=${indexed} saltados=${skipped} sin_foto=${noPhoto} fallidos=${failed} ` +
      `(proveedor=${provider.name}, modelo=${provider.model})`,
  );
}

main().catch((err) => {
  console.error("[index-product-images] error fatal:", err);
  process.exit(1);
});
