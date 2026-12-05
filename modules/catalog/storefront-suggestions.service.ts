import {
  getCatalogSupabase,
  withCatalogCache,
} from "@/lib/supabaseCatalogClient";
import {
  cameraDcWatts,
  cameraPoeWatts,
  OFFICIAL_CAMERA_POE_OVERRIDES,
  psuInfo,
  recorderConsumptionW,
  recorderPoePorts,
  recorderSata,
  specRowsForProduct,
  switchPoeInfo,
  upsWatts,
} from "@/lib/spec-crossing";
import type { StorefrontProductDetail } from "@/modules/catalog/storefront-product-detail.service";
import {
  getStorefrontProductsByIds,
  type StorefrontProduct,
} from "@/modules/catalog/storefront-products.service";

/**
 * Motor de «compra completa» (orden de Jose, 2026-12-05): sugerencias que
 * salen del CRUCE de las fichas técnicas oficiales ya cargadas en el
 * catálogo (ver `lib/spec-crossing.ts`). Nada se inventa: si el cruce no
 * cierra con datos de la ficha de AMBOS productos, no hay sugerencia.
 *
 * Clases:
 *  - poe-switch: kit IP cuyo grabador tiene menos puertos PoE que la
 *    cantidad de cámaras elegida → switch que cubre el déficit (puertos ≥
 *    déficit, presupuesto ≥ déficit × consumo PoE máx. de ESA cámara y
 *    capacidad por puerto verificada en la ficha del switch).
 *  - recorder-disk: DVR/NVR individual sin disco → disco de vigilancia
 *    compatible según bahías y capacidad por bahía de su ficha.
 *  - analog-psu / analog-balun / analog-cable: kit análogo (TurboHD) →
 *    fuente 12 V con canales y amperaje cruzados contra el consumo de la
 *    cámara, y baluns/cable si el contenido documentado del kit no los trae.
 *  - ups: grabador o kit → UPS cuyo vatiaje cubre el consumo del grabador.
 *  - mount / access-part: compatibilidades documentadas ya cargadas en
 *    `product_accessories` (caja/soporte = «montaje recomendado»; lector,
 *    cerradura, botón o fuente de una controladora o kit de acceso).
 */

export type PoeTier = {
  from: number;
  to: number;
  recorderModel: string;
  recorderPorts: number;
};

export type PurchaseSuggestion =
  | {
      kind: "poe-switch";
      cameraModel: string;
      cameraWatts: number;
      tiers: PoeTier[];
      options: {
        cameras: number;
        deficit: number;
        needW: number;
        product: StorefrontProduct;
        switchPorts: number;
        switchBudgetW: number;
        switchPerPortW: number | null;
      }[];
    }
  | {
      kind: "recorder-disk";
      product: StorefrontProduct;
      bays: number;
      maxPerBayTB: number;
      diskCapacityTB: number;
    }
  | {
      kind: "analog-psu";
      product: StorefrontProduct;
      cameraModel: string;
      cameraWatts: number;
      psuChannels: number;
      psuAmps: number;
    }
  | { kind: "analog-balun"; product: StorefrontProduct }
  | { kind: "analog-cable"; product: StorefrontProduct }
  | {
      kind: "ups";
      product: StorefrontProduct;
      recorderModel: string;
      consumptionW: number;
      upsWatts: number;
    }
  | { kind: "mount"; product: StorefrontProduct }
  | {
      kind: "access-part";
      product: StorefrontProduct;
      role: "reader" | "lock" | "exit-button" | "psu";
    };

type SpecRowLite = {
  id: string;
  sku: string;
  name: string;
  brand_id: string;
  price_client: number;
  specifications: string | null;
  specifications_en: string | null;
  description: string | null;
  description_en: string | null;
};

const SPEC_SELECT =
  "id, sku, name, brand_id, price_client, specifications, specifications_en, description, description_en";

function plainText(html: string | null | undefined): string {
  return (html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

async function fetchSpecRowBySku(sku: string): Promise<SpecRowLite | null> {
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select(SPEC_SELECT)
    // ilike: los SKU guardados no siempre respetan las mayúsculas del
    // modelo oficial (p. ej. «DS-7732NI-I4/24p» frente a «…/24P»).
    .ilike("sku", sku)
    .eq("active", true)
    .limit(1);
  if (error || !data?.length) return null;
  return data[0] as SpecRowLite;
}

const getSpecRowBySku = withCatalogCache(
  "suggestions:spec-row-by-sku",
  async (sku: string) => fetchSpecRowBySku(sku),
);

type SwitchCandidate = {
  productId: string;
  brandId: string;
  price: number;
  ports: number;
  budgetW: number;
  perPortW: number | null;
};

const getSwitchCandidates = withCatalogCache(
  "suggestions:switch-candidates",
  async (): Promise<SwitchCandidate[]> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT)
      .eq("active", true)
      .ilike("name", "%switch%");
    if (error || !data) return [];
    const out: SwitchCandidate[] = [];
    for (const row of data as SpecRowLite[]) {
      const info = switchPoeInfo(row.name, specRowsForProduct(row));
      // Sin capacidad por puerto verificable (ni valor ni estándar
      // declarado) el cruce no cierra: el switch queda fuera.
      if (!info || info.perPortW == null) continue;
      out.push({
        productId: row.id,
        brandId: row.brand_id,
        price: Number(row.price_client),
        ports: info.ports,
        budgetW: info.budgetW,
        perPortW: info.perPortW,
      });
    }
    return out;
  },
);

type PoolProduct = { productId: string; watts?: number; capacityTB?: number };

const getDiskProduct = withCatalogCache(
  "suggestions:disk",
  async (): Promise<PoolProduct | null> => {
    const row = await fetchSpecRowBySku("WD60PURXDN");
    if (!row) return null;
    const text = `${row.name} ${plainText(row.description)} ${plainText(row.description_en)}`;
    const m = /(\d+(?:[.,]\d+)?)\s*TB/i.exec(text);
    if (!m) return null;
    return { productId: row.id, capacityTB: Number.parseFloat(m[1].replace(",", ".")) };
  },
);

const getUpsProducts = withCatalogCache(
  "suggestions:ups",
  async (): Promise<PoolProduct[]> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT)
      .eq("active", true)
      .ilike("name", "%UPS%");
    if (error || !data) return [];
    const out: PoolProduct[] = [];
    for (const row of data as SpecRowLite[]) {
      const w = upsWatts(specRowsForProduct(row));
      if (w) out.push({ productId: row.id, watts: w.value });
    }
    return out;
  },
);

type PsuCandidate = {
  productId: string;
  price: number;
  channels: number;
  amps: number;
};

const getPsuCandidates = withCatalogCache(
  "suggestions:psu",
  async (): Promise<PsuCandidate[]> => {
    const supabase = await getCatalogSupabase();
    const { data: types } = await supabase
      .from("brand_types")
      .select("id")
      .eq("name", "Fuentes de Poder");
    const typeIds = (types ?? []).map((t) => String(t.id));
    if (typeIds.length === 0) return [];
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT)
      .eq("active", true)
      .in("brand_type_id", typeIds);
    if (error || !data) return [];
    const out: PsuCandidate[] = [];
    for (const row of data as SpecRowLite[]) {
      const info = psuInfo(
        specRowsForProduct(row),
        `${plainText(row.description)} ${plainText(row.description_en)}`,
      );
      if (info) {
        out.push({
          productId: row.id,
          price: Number(row.price_client),
          channels: info.channels,
          amps: info.amps,
        });
      }
    }
    return out;
  },
);

const getBalunProductId = withCatalogCache(
  "suggestions:balun",
  async (): Promise<string | null> => {
    const supabase = await getCatalogSupabase();
    const { data } = await supabase
      .from("products")
      .select("id, price_client")
      .eq("active", true)
      .ilike("name", "%balun%")
      .order("price_client", { ascending: true })
      .limit(1);
    return data?.length ? String(data[0].id) : null;
  },
);

const getCableProductId = withCatalogCache(
  "suggestions:cable",
  async (): Promise<string | null> => {
    const known = await fetchSpecRowBySku("DS-1LC1SCA2C-200B");
    if (known) return known.id;
    const supabase = await getCatalogSupabase();
    const { data } = await supabase
      .from("products")
      .select("id, price_client")
      .eq("active", true)
      .ilike("name", "%RG59%")
      .order("price_client", { ascending: true })
      .limit(1);
    return data?.length ? String(data[0].id) : null;
  },
);

const CAMERA_MODEL_RE = /(DS-2[A-Z][0-9A-Za-z\-/.]*|IPC-[0-9A-Za-z\-/.]+)/g;
const RECORDER_MODEL_RE = /((?:DS|iDS)-7[0-9A-Za-z\-/]+)/g;
const TIER_RE =
  /(?:de\s+)?(?:(\d+)\s*(?:u|a)\s*)?(\d+)\s*c[aá]maras?\s+con el\s+(?:NVR\s+)?(DS-[0-9A-Za-z\-/]+)\s+de\s+(\d+)\s+canales PoE/gi;
const ANALOG_CAMERA_RE = /(DS-2CE[0-9A-Za-z./-]+|DS-2AE[0-9A-Za-z./-]+)/g;

function modelsIn(text: string, re: RegExp): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(re)) out.add(m[1].replace(/[./]+$/, ""));
  return [...out];
}

async function cameraPoeWattsFor(model: string) {
  const row = await getSpecRowBySku(model);
  if (row) {
    const w = cameraPoeWatts(specRowsForProduct(row));
    if (w) return { watts: w.value, source: w.source };
  }
  const override = OFFICIAL_CAMERA_POE_OVERRIDES[model.toUpperCase()];
  if (override) return { watts: override.watts, source: override.source };
  return null;
}

async function recorderPortsFor(model: string) {
  const row = await getSpecRowBySku(model);
  if (!row) return null;
  const ports = recorderPoePorts(specRowsForProduct(row), model);
  return ports ? { ports: ports.value, source: ports.source } : null;
}

function pickSwitch(
  candidates: SwitchCandidate[],
  deficit: number,
  wattsEach: number,
  brandId: string,
): SwitchCandidate | null {
  const need = deficit * wattsEach;
  const ok = candidates.filter(
    (c) =>
      c.ports >= deficit &&
      c.budgetW >= need &&
      (c.perPortW == null || c.perPortW >= wattsEach),
  );
  ok.sort((a, b) => {
    const brandDiff =
      (a.brandId === brandId ? 0 : 1) - (b.brandId === brandId ? 0 : 1);
    return brandDiff !== 0 ? brandDiff : a.price - b.price;
  });
  return ok[0] ?? null;
}

function classifyAccessory(
  product: StorefrontProduct,
): "mount" | "reader" | "lock" | "exit-button" | "psu" | null {
  const s = `${product.name} ${product.category_name ?? ""}`.toLowerCase();
  if (/junction box|caja de conexiones|caja de conexión/.test(s)) return "mount";
  if (/soporte|bracket|montaje|mount/.test(s)) return "mount";
  if (/lector|reader/.test(s)) return "reader";
  if (/cerradura|chapa|magn[eé]tic|electric lock|maglock/.test(s)) return "lock";
  if (/bot[oó]n de salida|exit button|push button/.test(s)) return "exit-button";
  if (/fuente de poder|power supply/.test(s)) return "psu";
  return null;
}

export async function getPurchaseSuggestions(
  product: StorefrontProductDetail,
  accessoryProducts: StorefrontProduct[],
): Promise<PurchaseSuggestion[]> {
  const suggestions: PurchaseSuggestion[] = [];
  const variants = product.variants ?? [];
  const cameraQuantities = [
    ...new Set(
      variants
        .map((v) => Number.parseInt(v.option_values?.cameras ?? "", 10))
        .filter((n) => Number.isFinite(n)),
    ),
  ].sort((a, b) => a - b);
  const isKit = cameraQuantities.length > 0;
  const descText = `${plainText(product.description_en)} ${plainText(product.description)}`;

  const cardById = new Map<string, StorefrontProduct>();
  const cardsFor = async (ids: string[]) => {
    const missing = ids.filter((id) => !cardById.has(id));
    if (missing.length) {
      for (const p of await getStorefrontProductsByIds(missing)) {
        cardById.set(p.id, p);
      }
    }
    return ids
      .map((id) => cardById.get(id))
      .filter((p): p is StorefrontProduct => Boolean(p));
  };

  // ---------- Kits: grabador(es) documentados en la descripción ----------
  let kitRecorder: { model: string; consumptionW: number } | null = null;
  if (isKit) {
    const recorderModels = modelsIn(descText, RECORDER_MODEL_RE);

    // Clase PoE: tramos por cantidad (mapeo documentado) o grabador único.
    const tiers: PoeTier[] = [];
    for (const m of descText.matchAll(TIER_RE)) {
      const model = m[3];
      const verified = await recorderPortsFor(model);
      if (verified && verified.ports === Number.parseInt(m[4], 10)) {
        tiers.push({
          from: m[1] ? Number.parseInt(m[1], 10) : Number.parseInt(m[2], 10),
          to: Number.parseInt(m[2], 10),
          recorderModel: model,
          recorderPorts: verified.ports,
        });
      }
    }
    if (tiers.length === 0 && recorderModels.length === 1) {
      const verified = await recorderPortsFor(recorderModels[0]);
      if (verified) {
        tiers.push({
          from: cameraQuantities[0],
          to: cameraQuantities[cameraQuantities.length - 1],
          recorderModel: recorderModels[0],
          recorderPorts: verified.ports,
        });
      }
    }

    const cameraModels = modelsIn(descText, CAMERA_MODEL_RE);
    const analogModels = modelsIn(descText, ANALOG_CAMERA_RE);

    if (tiers.length > 0) {
      let cam: { model: string; watts: number } | null = null;
      for (const model of cameraModels) {
        const w = await cameraPoeWattsFor(model);
        if (w) {
          cam = { model, watts: w.watts };
          break;
        }
      }
      if (cam) {
        const candidates = await getSwitchCandidates();
        const options: Extract<PurchaseSuggestion, { kind: "poe-switch" }>["options"] = [];
        for (const qty of cameraQuantities) {
          const tier =
            tiers.find((t) => qty >= t.from && qty <= t.to) ?? tiers[tiers.length - 1];
          const deficit = qty - tier.recorderPorts;
          if (deficit <= 0) continue;
          const picked = pickSwitch(candidates, deficit, cam.watts, product.brand_id);
          if (!picked) continue;
          const [card] = await cardsFor([picked.productId]);
          if (!card) continue;
          options.push({
            cameras: qty,
            deficit,
            needW: Math.round(deficit * cam.watts * 10) / 10,
            product: card,
            switchPorts: picked.ports,
            switchBudgetW: picked.budgetW,
            switchPerPortW: picked.perPortW,
          });
        }
        if (options.length > 0) {
          suggestions.push({
            kind: "poe-switch",
            cameraModel: cam.model,
            cameraWatts: cam.watts,
            tiers,
            options,
          });
        }
      }
    }

    // Clase análoga: fuente 12 V + baluns + cable (contenido documentado
    // de estos kits = cámaras + grabador + disco elegido; la fuente, los
    // baluns y el cable NO vienen incluidos).
    if (analogModels.length > 0) {
      let cam: { model: string; watts: number } | null = null;
      for (const model of analogModels) {
        const row = await getSpecRowBySku(model);
        if (!row) continue;
        const w = cameraDcWatts(specRowsForProduct(row));
        if (w) {
          cam = { model, watts: w.value };
          break;
        }
      }
      if (cam) {
        const psus = await getPsuCandidates();
        const maxQty = cameraQuantities[cameraQuantities.length - 1];
        const perCamAmps = cam.watts / 12;
        const fitting = psus
          .filter((p) => p.amps >= Math.min(maxQty, p.channels) * perCamAmps)
          .sort((a, b) => a.price - b.price);
        const psu = fitting[0];
        if (psu) {
          const [card] = await cardsFor([psu.productId]);
          if (card) {
            suggestions.push({
              kind: "analog-psu",
              product: card,
              cameraModel: cam.model,
              cameraWatts: cam.watts,
              psuChannels: psu.channels,
              psuAmps: psu.amps,
            });
          }
        }
        const balunId = await getBalunProductId();
        if (balunId) {
          const [card] = await cardsFor([balunId]);
          if (card) suggestions.push({ kind: "analog-balun", product: card });
        }
        const cableId = await getCableProductId();
        if (cableId) {
          const [card] = await cardsFor([cableId]);
          if (card) suggestions.push({ kind: "analog-cable", product: card });
        }
      }
    }

    // UPS del kit: consumo del grabador documentado.
    for (const model of recorderModels) {
      const row = await getSpecRowBySku(model);
      if (!row) continue;
      const cons = recorderConsumptionW(specRowsForProduct(row));
      if (cons) {
        kitRecorder = { model, consumptionW: cons.value };
        break;
      }
    }
  }

  // ---------- Grabador individual: disco + UPS ----------
  const typeName = product.brand_type_name ?? "";
  const isRecorder = /^(DVR|NVR)$/i.test(typeName.trim());
  if (isRecorder && !isKit) {
    const rows = specRowsForProduct(product);
    const hasDiskVariants = variants.some((v) => v.option_values?.hardDrive);
    const nameSaysDisk = /\bHDD\b|WD PURPLE|disco incluido/i.test(product.name);
    const sata = recorderSata(rows);
    const disk = await getDiskProduct();
    if (!hasDiskVariants && !nameSaysDisk && sata && disk?.capacityTB != null && disk.capacityTB <= sata.maxPerBayTB) {
      const [card] = await cardsFor([disk.productId]);
      if (card) {
        suggestions.push({
          kind: "recorder-disk",
          product: card,
          bays: sata.bays,
          maxPerBayTB: sata.maxPerBayTB,
          diskCapacityTB: disk.capacityTB,
        });
      }
    }
    const cons = recorderConsumptionW(rows);
    if (cons) kitRecorder = { model: product.sku, consumptionW: cons.value };
  }

  // ---------- UPS (grabadores y kits con grabador de consumo verificado) ----------
  if (kitRecorder) {
    const upsList = await getUpsProducts();
    const fitting = upsList
      .filter((u) => (u.watts ?? 0) >= kitRecorder!.consumptionW)
      .sort((a, b) => (a.watts ?? 0) - (b.watts ?? 0));
    if (fitting.length > 0) {
      const [card] = await cardsFor([fitting[0].productId]);
      if (card) {
        suggestions.push({
          kind: "ups",
          product: card,
          recorderModel: kitRecorder.model,
          consumptionW: kitRecorder.consumptionW,
          upsWatts: fitting[0].watts ?? 0,
        });
      }
    }
  }

  // ---------- Compatibilidades documentadas: montajes y control de acceso ----------
  const isAccessBase =
    /control de acceso/i.test(typeName) ||
    /control de acceso|access control|kit de acceso/i.test(product.name);
  for (const accessory of accessoryProducts) {
    const cls = classifyAccessory(accessory);
    if (cls === "mount") {
      suggestions.push({ kind: "mount", product: accessory });
    } else if (cls && isAccessBase) {
      suggestions.push({ kind: "access-part", product: accessory, role: cls });
    }
  }

  return suggestions;
}
