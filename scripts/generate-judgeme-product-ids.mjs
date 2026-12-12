/**
 * Regenera `lib/judgeme/shopify-product-ids.json` (SKU → id numérico de
 * producto en Shopify) desde el estado compartido de catálogo de HF
 * (`shopify_catalog_state.json`, un nivel por encima del repo).
 *
 * Judge.me asocia las reseñas por el id externo de Shopify, así que la
 * integración necesita este mapa. Hay que re-ejecutar el script cuando las
 * pistas de producción creen productos nuevos que deban poder recibir
 * reseñas de Judge.me:
 *
 *   node scripts/generate-judgeme-product-ids.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const statePath = join(repoRoot, "..", "shopify_catalog_state.json");
const outPath = join(repoRoot, "lib", "judgeme", "shopify-product-ids.json");

const state = JSON.parse(readFileSync(statePath, "utf8"));
const out = {};
for (const [sku, info] of Object.entries(state)) {
  const gid = info && typeof info === "object" ? info.gid : null;
  if (typeof gid === "string" && gid.startsWith("gid://shopify/Product/")) {
    const numeric = Number(gid.slice("gid://shopify/Product/".length));
    if (Number.isFinite(numeric) && numeric > 0) out[sku] = numeric;
  }
}
const sorted = Object.fromEntries(
  Object.entries(out).sort(([a], [b]) => a.localeCompare(b)),
);
writeFileSync(outPath, JSON.stringify(sorted));
console.log(
  `shopify-product-ids.json: ${Object.keys(sorted).length} SKU mapeados`,
);
