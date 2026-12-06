import "server-only";

import type { Locale } from "@/components/i18n/translations";
import { plainTextFromHtml } from "@/lib/plainTextFromHtml";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { getCatalogSearchSuggestions } from "@/modules/catalog/catalog-search.service";
import { listAccessoryStorefrontProducts } from "@/modules/catalog/storefront-product-accessories.service";
import { getStorefrontProductDetailById } from "@/modules/catalog/storefront-product-detail.service";
import {
  storefrontLocalizedText,
  storefrontProductDisplayName,
} from "@/modules/catalog/storefront-product.shared";

/**
 * Contexto de catálogo para el chatbot. REGLA DE SEGURIDAD: los DTO de
 * este módulo NUNCA incluyen price_business, stock ni ningún dato interno;
 * solo el precio público (price_client) puede salir hacia el modelo o
 * hacia el widget.
 *
 * La recuperación es consciente de ATRIBUTOS: detecta marca, resolución,
 * visión nocturna a color (ColorVu), audio/micrófono, formato, tipo de
 * producto, canales y PoE en el mensaje (y en el historial reciente), y
 * rankea los productos reales del catálogo por cuántos atributos cumplen,
 * para que al modelo le lleguen candidatas válidas y no palabras sueltas.
 * Si no se detecta ningún atributo, se usa la búsqueda por palabras clave
 * de siempre.
 */

export type ChatProductCard = {
  id: string;
  name: string;
  sku: string;
  brand: string;
  price: number;
  url: string;
  imageUrl: string | null;
};

export type ChatCatalogContext = {
  cards: ChatProductCard[];
  contextText: string;
};

const MAX_CARDS = 6;
const MAX_CONTEXT_PRODUCTS = 4;
const MAX_POOL_IDS = 180;

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Copia normalizada para puntuar: guiones y barras cuentan como espacios. */
function scoringText(value: string): string {
  return normalizeText(value).replace(/[-/]+/g, " ");
}

const STOPWORDS = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "en",
  "para", "por", "con", "sin", "que", "qué", "como", "cómo", "cuanto",
  "cuánto", "cuesta", "cuestan", "precio", "precios", "quiero", "necesito",
  "busco", "tienen", "tiene", "hay", "me", "mi", "mis", "su", "sus", "al",
  "lo", "es", "son", "y", "o", "a", "e", "the", "a", "an", "of", "for",
  "with", "without", "what", "is", "are", "do", "you", "have", "i", "need",
  "want", "looking", "price", "cost", "much", "how",
]);

/** Consultas candidatas a partir del mensaje libre del cliente. */
function candidateQueries(message: string): string[] {
  const queries: string[] = [];
  const push = (q: string) => {
    const clean = q.trim().slice(0, 80);
    if (clean.length >= 2 && !queries.includes(clean)) queries.push(clean);
  };

  push(message);

  // Tokens tipo SKU/modelo (contienen dígito): DS-2CD2183G2, X915S, IPC2122…
  const skuTokens = message.match(/[A-Za-z0-9][A-Za-z0-9\-/]{3,}/g) ?? [];
  for (const token of skuTokens) {
    if (/\d/.test(token)) push(token);
  }

  // Palabras con contenido (sin stopwords), solas y en parejas consecutivas.
  const words = normalizeText(message)
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  for (let i = 0; i < words.length - 1 && queries.length < 6; i++) {
    push(`${words[i]} ${words[i + 1]}`);
  }
  for (const word of words) {
    if (queries.length >= 7) break;
    push(word);
  }
  return queries.slice(0, 7);
}

async function searchCards(
  message: string,
  locale: Locale,
): Promise<ChatProductCard[]> {
  const byId = new Map<string, ChatProductCard>();
  for (const query of candidateQueries(message)) {
    if (byId.size >= MAX_CARDS) break;
    try {
      const suggestions = await getCatalogSearchSuggestions(query, locale);
      for (const product of suggestions.products) {
        if (byId.has(product.id)) continue;
        byId.set(product.id, {
          id: product.id,
          name: product.title,
          sku: product.sku,
          brand: product.brand,
          price: product.price,
          url: product.url,
          imageUrl: product.imageUrl,
        });
        if (byId.size >= MAX_CARDS) break;
      }
    } catch (error) {
      console.error("[chat] fallo buscando en el catálogo:", error);
    }
  }
  return [...byId.values()];
}

/** Ficha resumida + accesorios documentados de un producto, como texto. */
async function productDetailText(
  card: ChatProductCard,
  locale: Locale,
): Promise<string> {
  try {
    const detail = await getStorefrontProductDetailById(card.id);
    if (!detail) return "";
    const name = storefrontProductDisplayName(detail, locale);
    const brand = storefrontLocalizedText(
      locale,
      detail.brand_name,
      detail.brand_name_en,
    );
    const description = plainTextFromHtml(
      locale === "en" ? detail.description_en ?? detail.description : detail.description,
    ).slice(0, 700);
    const specs = plainTextFromHtml(
      locale === "en"
        ? detail.specifications_en ?? detail.specifications
        : detail.specifications,
    ).slice(0, 1400);

    const lines = [
      `PRODUCTO: ${name} (SKU ${detail.sku}, marca ${brand})`,
      `Precio público: $${detail.price_client.toFixed(2)}`,
      `Enlace: /products/${detail.slug}`,
    ];
    if (description) lines.push(`Descripción: ${description}`);
    if (specs) lines.push(`Ficha técnica oficial: ${specs}`);

    const accessories = await listAccessoryStorefrontProducts(card.id);
    if (accessories.length > 0) {
      const accText = accessories
        .slice(0, 6)
        .map((acc) => {
          const accName = storefrontProductDisplayName(acc, locale);
          return `${accName} (SKU ${acc.sku}, $${acc.price_client.toFixed(2)}, /products/${acc.slug})`;
        })
        .join("; ");
      lines.push(`Accesorios compatibles documentados por el fabricante: ${accText}`);
    }
    return lines.join("\n");
  } catch (error) {
    console.error("[chat] fallo cargando la ficha para el contexto:", error);
    return "";
  }
}

async function buildContextFromCards(
  cards: ChatProductCard[],
  locale: Locale,
  headerLines: string[] = [],
): Promise<ChatCatalogContext> {
  const detailTexts: string[] = [];
  for (const card of cards.slice(0, MAX_CONTEXT_PRODUCTS)) {
    const text = await productDetailText(card, locale);
    if (text) detailTexts.push(text);
  }

  const listing = cards
    .map(
      (c) =>
        `- ${c.name} (SKU ${c.sku}, ${c.brand}) — precio público $${c.price.toFixed(2)} — ${c.url}`,
    )
    .join("\n");

  const contextText = [
    ...headerLines,
    "PRODUCTOS DEL CATÁLOGO RELACIONADOS CON LA CONSULTA (datos reales, precios públicos):",
    listing,
    ...(detailTexts.length
      ? ["", "FICHAS DE LOS PRIMEROS RESULTADOS:", ...detailTexts]
      : []),
  ].join("\n");

  return { cards, contextText };
}

/* ------------------------------------------------------------------ */
/* Detección de atributos                                              */
/* ------------------------------------------------------------------ */

type ProductFormat = "bullet" | "turret" | "dome" | "ptz";
type ProductKind = "camera" | "kit" | "nvr" | "dvr";
type Technology = "ip" | "analog";

type DetectedAttributes = {
  brandIds: string[];
  brandLabels: string[];
  resolutionMp: number | null;
  colorNight: boolean;
  audio: boolean;
  format: ProductFormat | null;
  kind: ProductKind | null;
  channels: number | null;
  poe: boolean;
  technology: Technology | null;
};

type PartialAttributes = Omit<DetectedAttributes, "brandIds" | "brandLabels"> & {
  brandNames: string[];
};

function emptyPartial(): PartialAttributes {
  return {
    brandNames: [],
    resolutionMp: null,
    colorNight: false,
    audio: false,
    format: null,
    kind: null,
    channels: null,
    poe: false,
    technology: null,
  };
}

function parseResolutionMp(text: string): number | null {
  const mpMatch = text.match(
    /(\d{1,2}(?:[.,]\d+)?)\s*(?:mp|megapixeles|megapixel|megapixels)\b/,
  );
  if (mpMatch) {
    const value = parseFloat(mpMatch[1].replace(",", "."));
    if (Number.isFinite(value) && value > 0) return Math.round(value);
  }
  if (/\b4k\b/.test(text)) return 8;
  if (/\b8k\b/.test(text)) return 16;
  if (/\b2k\b/.test(text)) return 4;
  if (/\b1080p\b/.test(text)) return 2;
  if (/\b720p\b/.test(text)) return 1;
  return null;
}

function parseAttributesFromText(text: string): PartialAttributes {
  const t = scoringText(text);
  const attrs = emptyPartial();

  attrs.resolutionMp = parseResolutionMp(t);
  attrs.colorNight =
    /colorvu/.test(t) ||
    /a color/.test(t) ||
    /full color/.test(t) ||
    /smart hybrid light/.test(t) ||
    /color night/.test(t) ||
    /night vision in color/.test(t);
  attrs.audio = /\baudio\b/.test(t) || /microfono/.test(t) || /microphone/.test(t);
  attrs.poe = /\bpoe\b/.test(t);

  // Tecnología: «la quiero IP» frente a análoga/Turbo HD. El token suelto
  // «ip» no choca con «ip67» (sin frontera de palabra) ni con «equipo».
  if (/turbo ?hd|hdtvi|hd tvi|\btvi\b|coaxial|analog/.test(t)) {
    attrs.technology = "analog";
  } else if (/\bip\b/.test(t)) {
    attrs.technology = "ip";
  }

  if (/\bptz\b/.test(t) || /speed dome/.test(t)) attrs.format = "ptz";
  else if (/\bbullet\b/.test(t) || /\bbala\b/.test(t)) attrs.format = "bullet";
  else if (/\bturret\b/.test(t) || /\btorreta\b/.test(t)) attrs.format = "turret";
  else if (/\bdomo\b/.test(t) || /\bdome\b/.test(t)) attrs.format = "dome";

  if (/\bkit\b/.test(t) || /sistema de camaras/.test(t) || /paquete de camaras/.test(t)) {
    attrs.kind = "kit";
  } else if (/\bnvr\b/.test(t)) {
    attrs.kind = "nvr";
  } else if (/\bdvr\b/.test(t) || /\bxvr\b/.test(t)) {
    attrs.kind = "dvr";
  } else if (/\bcamara/.test(t) || /\bcamera/.test(t)) {
    attrs.kind = "camera";
  }

  const channelsMatch = t.match(/(\d{1,2})\s*(?:camaras|canales|channels?|ch)\b/);
  if (channelsMatch && attrs.kind === "kit") {
    attrs.channels = parseInt(channelsMatch[1], 10);
  }

  return attrs;
}

/** Marcas vivas de la tienda, con caché corta en memoria. */
type BrandRow = { id: string; name: string; name_en: string | null };
let brandsCache: { at: number; rows: BrandRow[] } | null = null;
const BRANDS_CACHE_MS = 10 * 60 * 1000;

async function listStoreBrands(): Promise<BrandRow[]> {
  if (brandsCache && Date.now() - brandsCache.at < BRANDS_CACHE_MS) {
    return brandsCache.rows;
  }
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("brands")
    .select("id, name, name_en")
    .limit(200);
  if (error) throw error;
  const rows = (data ?? []) as BrandRow[];
  brandsCache = { at: Date.now(), rows };
  return rows;
}

function detectBrands(
  text: string,
  brands: BrandRow[],
): { ids: string[]; labels: string[] } {
  const t = scoringText(text);
  const compact = t.replace(/\s+/g, "");
  const ids: string[] = [];
  const labels: string[] = [];
  for (const brand of brands) {
    const candidates = [brand.name, brand.name_en ?? ""]
      .map((n) => scoringText(n))
      .filter((n) => n.length >= 3);
    const hit = candidates.some(
      (n) => t.includes(n) || compact.includes(n.replace(/\s+/g, "")),
    );
    if (hit) {
      ids.push(brand.id);
      labels.push(brand.name);
    }
  }
  return { ids, labels };
}

async function detectAttributes(
  message: string,
  historyTexts: string[],
): Promise<DetectedAttributes | null> {
  const current = parseAttributesFromText(message);
  const fromHistory = parseAttributesFromText(historyTexts.join(" \n "));

  // El mensaje actual manda; el historial solo rellena lo que falta.
  const merged: PartialAttributes = {
    brandNames: [],
    resolutionMp: current.resolutionMp ?? fromHistory.resolutionMp,
    colorNight: current.colorNight || fromHistory.colorNight,
    audio: current.audio || fromHistory.audio,
    format: current.format ?? fromHistory.format,
    kind: current.kind ?? fromHistory.kind,
    channels: current.channels ?? fromHistory.channels,
    poe: current.poe || fromHistory.poe,
    technology: current.technology ?? fromHistory.technology,
  };

  let brandIds: string[] = [];
  let brandLabels: string[] = [];
  try {
    const brands = await listStoreBrands();
    const inCurrent = detectBrands(message, brands);
    const inHistory = detectBrands(historyTexts.join(" "), brands);
    const picked = inCurrent.ids.length > 0 ? inCurrent : inHistory;
    brandIds = picked.ids;
    brandLabels = picked.labels;
  } catch (error) {
    console.error("[chat] fallo cargando marcas para atributos:", error);
  }

  const hasAny =
    brandIds.length > 0 ||
    merged.resolutionMp !== null ||
    merged.colorNight ||
    merged.audio ||
    merged.format !== null ||
    merged.kind !== null ||
    merged.channels !== null ||
    merged.poe ||
    merged.technology !== null;
  if (!hasAny) return null;

  return { ...merged, brandIds, brandLabels };
}

/* ------------------------------------------------------------------ */
/* Recuperación y puntuación por atributos                             */
/* ------------------------------------------------------------------ */

type PoolRow = {
  id: string;
  sku: string;
  name: string;
  name_en: string | null;
  slug: string;
  price_client: number;
  description: string | null;
  description_en: string | null;
  specifications: string | null;
  specifications_en: string | null;
  brand_id: string | null;
  brands: { name: string; name_en: string | null } | null;
  brand_types: { name: string; name_en: string | null } | null;
  product_images:
    | Array<{ url: string; is_primary: boolean; sort_order: number | null }>
    | null;
};

const POOL_SELECT =
  "id, sku, name, name_en, slug, price_client, description, description_en, specifications, specifications_en, brand_id, brands ( name, name_en ), brand_types ( name, name_en ), product_images ( url, is_primary, sort_order )";

/** Filtro OR de ilike sobre nombre/descripción/ficha para un grupo de términos. */
function orIlike(terms: string[]): string {
  const parts: string[] = [];
  for (const term of terms) {
    for (const column of ["name", "description", "specifications"]) {
      parts.push(`${column}.ilike.%${term}%`);
    }
  }
  return parts.join(",");
}

async function fetchEvidenceIds(
  attrs: DetectedAttributes,
): Promise<Set<string>> {
  const admin = createSupabaseAdminClient();
  const ids = new Set<string>();

  const groups: string[] = [];
  if (attrs.resolutionMp !== null) {
    const mp = attrs.resolutionMp;
    const terms = [`${mp} mp`, `${mp}mp`, `${mp} megap`];
    if (mp === 8) terms.push("4k");
    if (mp === 2) terms.push("1080p");
    groups.push(orIlike(terms));
  }
  if (attrs.colorNight) {
    groups.push(
      orIlike([
        "colorvu",
        "full color",
        "full-color",
        "color 24/7",
        "visión a color",
        "vision a color",
        "smart hybrid light",
      ]),
    );
  }
  if (attrs.audio) {
    groups.push(
      orIlike([
        "micrófono",
        "microfono",
        "microphone",
        "con audio",
        "audio integrado",
        "built-in mic",
      ]),
    );
  }
  if (attrs.poe) {
    groups.push(orIlike(["poe"]));
  }
  if (attrs.technology === "ip") {
    groups.push(
      orIlike([" ip ", "ip poe", "onvif", "rtsp", "cámara ip", "camara ip", "ip camera"]),
    );
  }
  if (attrs.technology === "analog") {
    groups.push(orIlike(["turbo hd", "turbohd", "hdtvi", "hd-tvi", "tvi"]));
  }
  if (attrs.format) {
    const term =
      attrs.format === "dome"
        ? "domo"
        : attrs.format === "ptz"
          ? "ptz"
          : attrs.format;
    groups.push(`name.ilike.%${term}%,name_en.ilike.%${term}%`);
  }
  if (attrs.kind === "kit") {
    groups.push("name.ilike.%kit%");
  }

  // Se recoge la lista de cada grupo y se fusiona en round-robin para que
  // ningún grupo (p. ej. resolución) deje fuera a los demás al llenar el tope.
  const groupLists: string[][] = [];
  for (const group of groups) {
    try {
      let query = admin
        .from("products")
        .select("id")
        .eq("active", true)
        .or(group)
        .limit(120);
      if (attrs.brandIds.length > 0) {
        query = query.in("brand_id", attrs.brandIds);
      }
      const { data, error } = await query;
      if (error) {
        console.error("[chat] fallo en consulta de evidencia:", error);
        continue;
      }
      groupLists.push(
        ((data ?? []) as Array<{ id: string }>).map((row) => row.id),
      );
    } catch (error) {
      console.error("[chat] fallo en consulta de evidencia:", error);
    }
  }
  const maxLen = Math.max(0, ...groupLists.map((list) => list.length));
  for (let i = 0; i < maxLen && ids.size < MAX_POOL_IDS; i++) {
    for (const list of groupLists) {
      if (i < list.length) ids.add(list[i]);
      if (ids.size >= MAX_POOL_IDS) break;
    }
  }

  // Sin grupos de evidencia (solo marca/tipo): la marca acota el universo.
  if (groups.length === 0 && attrs.brandIds.length > 0) {
    try {
      const { data } = await admin
        .from("products")
        .select("id")
        .eq("active", true)
        .in("brand_id", attrs.brandIds)
        .order("name")
        .limit(MAX_POOL_IDS);
      for (const row of (data ?? []) as Array<{ id: string }>) ids.add(row.id);
    } catch (error) {
      console.error("[chat] fallo cargando productos de la marca:", error);
    }
  }

  return ids;
}

function extractMpNumbers(text: string): number[] {
  const found = new Set<number>();
  for (const match of text.matchAll(/(\d{1,2})\s*(?:mp|megapixeles|megapixel)\b/g)) {
    found.add(parseInt(match[1], 10));
  }
  if (/\b4k\b/.test(text)) found.add(8);
  return [...found];
}

function matchesResolution(row: PoolRow, mp: number, nameText: string, fullText: string): boolean {
  const fromName = extractMpNumbers(nameText);
  if (fromName.length > 0) return fromName.includes(mp);
  const fromFull = extractMpNumbers(fullText);
  if (fromFull.length === 0) return false;
  return Math.max(...fromFull) === mp;
}

/**
 * Tecnología real de un producto según su nombre, su ficha y su SKU.
 * Una ficha que declara TVI/Turbo HD manda: es análoga aunque mencione
 * «coaxial» junto a señales de red. Las IP se reconocen por el «IP» del
 * nombre, por ONVIF/RTSP/Ethernet/RJ45 en la ficha o por las familias de
 * SKU de red (DS-2CD/2DE/2XS, IPC). El «coaxial» a secas solo cuenta como
 * análoga cuando no hay ninguna señal de red.
 */
function classifyTechnology(
  row: PoolRow,
  nameText: string,
  fullText: string,
): Technology | null {
  const skuText = scoringText(row.sku);
  const hasTvi =
    /turbo ?hd|turbohd|hdtvi|hd tvi|\btvi\b/.test(fullText) ||
    /\b2ce\d|\b2cc\d/.test(skuText);
  if (hasTvi) return "analog";
  const hasNet =
    /\bip\b/.test(nameText) ||
    /onvif|rtsp|ethernet|rj ?45/.test(fullText) ||
    /\b2cd\d|\b2de\d|\b2xs\d/.test(skuText) ||
    /^ipc\b/.test(skuText);
  if (hasNet) return "ip";
  if (/coaxial|\bbnc\b/.test(fullText)) return "analog";
  return null;
}

const COLOR_NIGHT_RE =
  /colorvu|full color|color 24 7|24 7 color|smart hybrid light|vision a color|imagen a color/;
const AUDIO_RE =
  /microfono|microphone|built in mic|mic integrado|con audio|audio integrado|incluye audio/;

type ScoredProduct = {
  card: ChatProductCard;
  matched: string[];
  missing: string[];
  score: number;
  nameHits: number;
};

function scoreRow(
  row: PoolRow,
  attrs: DetectedAttributes,
  locale: Locale,
): ScoredProduct | null {
  // Filtros duros: la marca pedida y el tipo de producto pedido mandan.
  if (attrs.brandIds.length > 0) {
    if (!row.brand_id || !attrs.brandIds.includes(row.brand_id)) return null;
  }

  const nameText = scoringText(`${row.name} ${row.name_en ?? ""}`);
  const typeText = scoringText(
    `${row.brand_types?.name ?? ""} ${row.brand_types?.name_en ?? ""}`,
  );
  const fullText = scoringText(
    [
      row.name,
      row.name_en ?? "",
      plainTextFromHtml(row.description ?? ""),
      plainTextFromHtml(row.description_en ?? ""),
      plainTextFromHtml(row.specifications ?? ""),
      plainTextFromHtml(row.specifications_en ?? ""),
    ].join(" "),
  );

  if (attrs.kind) {
    const kindOk =
      attrs.kind === "camera"
        ? /camara|camera/.test(nameText) || /camara|camera/.test(typeText)
        : attrs.kind === "kit"
          ? /\bkit\b/.test(nameText) || /\bkit\b/.test(typeText)
          : attrs.kind === "nvr"
            ? /\bnvr\b/.test(nameText)
            : /\bdvr\b|\bxvr\b/.test(nameText);
    if (!kindOk) return null;
  }

  // Tecnología pedida (IP frente a análoga): la contraria probada queda
  // fuera, como la marca o el tipo; la no documentada solo pierde el punto.
  const technology = classifyTechnology(row, nameText, fullText);
  if (
    attrs.technology &&
    technology !== null &&
    technology !== attrs.technology
  ) {
    return null;
  }

  const matched: string[] = [];
  const missing: string[] = [];
  let nameHits = 0;
  const track = (
    ok: boolean,
    label: string,
    nameOk: boolean,
    active: boolean,
  ) => {
    if (!active) return;
    if (ok) {
      matched.push(label);
      if (nameOk) nameHits += 1;
    } else {
      missing.push(label);
    }
  };

  const L = {
    resolution: `${attrs.resolutionMp} MP`,
    colorNight:
      locale === "en" ? "color night vision (ColorVu)" : "visión nocturna a color (ColorVu)",
    audio: locale === "en" ? "audio/microphone" : "audio/micrófono",
    format: attrs.format ?? "",
    channels:
      locale === "en" ? `${attrs.channels} channels` : `${attrs.channels} canales`,
    poe: "PoE",
    technology:
      attrs.technology === "ip"
        ? "IP"
        : locale === "en"
          ? "analog (Turbo HD)"
          : "análoga (Turbo HD)",
  };

  if (attrs.resolutionMp !== null) {
    const ok = matchesResolution(row, attrs.resolutionMp, nameText, fullText);
    track(ok, L.resolution, extractMpNumbers(nameText).includes(attrs.resolutionMp), true);
  }
  if (attrs.colorNight) {
    track(COLOR_NIGHT_RE.test(fullText), L.colorNight, COLOR_NIGHT_RE.test(nameText), true);
  }
  if (attrs.audio) {
    track(AUDIO_RE.test(fullText), L.audio, AUDIO_RE.test(nameText), true);
  }
  if (attrs.format) {
    const formatRe =
      attrs.format === "bullet"
        ? /bullet|bala/
        : attrs.format === "turret"
          ? /turret|torreta/
          : attrs.format === "dome"
            ? /domo|dome/
            : /ptz|speed dome/;
    track(
      formatRe.test(nameText) || formatRe.test(typeText),
      L.format,
      formatRe.test(nameText),
      true,
    );
  }
  if (attrs.channels !== null) {
    const channelNumbers = new Set<number>();
    for (const match of nameText.matchAll(/(\d{1,2})\s*(?:camaras|canales|channels?|ch)\b/g)) {
      channelNumbers.add(parseInt(match[1], 10));
    }
    track(channelNumbers.has(attrs.channels), L.channels, channelNumbers.has(attrs.channels), true);
  }
  if (attrs.poe) {
    const poeOk = /\bpoe\b/.test(fullText) && !/no poe|sin poe|non poe/.test(nameText);
    track(poeOk, L.poe, /\bpoe\b/.test(nameText), true);
  }
  if (attrs.technology) {
    track(
      technology === attrs.technology,
      L.technology,
      technology === attrs.technology && /\bip\b/.test(nameText),
      true,
    );
  }

  const images = [...(row.product_images ?? [])].sort((a, b) => {
    if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
    return (a.sort_order ?? 0) - (b.sort_order ?? 0);
  });

  return {
    card: {
      id: row.id,
      name: storefrontLocalizedText(locale, row.name, row.name_en),
      sku: row.sku,
      brand: row.brands
        ? storefrontLocalizedText(locale, row.brands.name, row.brands.name_en)
        : "",
      price: row.price_client,
      url: `/products/${row.slug}`,
      imageUrl: images[0]?.url ?? null,
    },
    matched,
    missing,
    score: matched.length,
    nameHits,
  };
}

async function attributeSearch(
  message: string,
  historyTexts: string[],
  locale: Locale,
): Promise<ChatCatalogContext | null> {
  const attrs = await detectAttributes(message, historyTexts);
  if (!attrs) return null;

  const softCount =
    (attrs.resolutionMp !== null ? 1 : 0) +
    (attrs.colorNight ? 1 : 0) +
    (attrs.audio ? 1 : 0) +
    (attrs.format ? 1 : 0) +
    (attrs.channels !== null ? 1 : 0) +
    (attrs.poe ? 1 : 0) +
    (attrs.technology ? 1 : 0);

  const poolIds = await fetchEvidenceIds(attrs);
  if (poolIds.size === 0) return null;

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("products")
    .select(POOL_SELECT)
    .eq("active", true)
    .in("id", [...poolIds]);
  if (error || !data) {
    if (error) console.error("[chat] fallo cargando el pool por atributos:", error);
    return null;
  }

  const scored: ScoredProduct[] = [];
  for (const row of data as unknown as PoolRow[]) {
    const result = scoreRow(row, attrs, locale);
    if (!result) continue;
    // Con atributos de detalle pedidos, un producto que no cumple ninguno
    // no es una alternativa real: fuera.
    if (softCount > 0 && result.score === 0) continue;
    scored.push(result);
  }
  if (scored.length === 0) return null;

  scored.sort(
    (a, b) =>
      b.score - a.score || b.nameHits - a.nameHits || a.card.price - b.card.price,
  );
  const top = scored.slice(0, MAX_CARDS);
  const cards = top.map((s) => s.card);

  const requested: string[] = [];
  if (attrs.brandLabels.length > 0) requested.push(attrs.brandLabels.join(" / "));
  if (attrs.resolutionMp !== null) requested.push(`${attrs.resolutionMp} MP`);
  if (attrs.colorNight)
    requested.push(locale === "en" ? "color night vision" : "visión nocturna a color");
  if (attrs.audio) requested.push(locale === "en" ? "audio" : "audio/micrófono");
  if (attrs.format) requested.push(attrs.format);
  if (attrs.channels !== null)
    requested.push(
      locale === "en" ? `${attrs.channels} channels` : `${attrs.channels} canales`,
    );
  if (attrs.poe) requested.push("PoE");
  if (attrs.technology === "ip") requested.push("IP");
  if (attrs.technology === "analog")
    requested.push(locale === "en" ? "analog (Turbo HD)" : "análoga (Turbo HD)");

  const bestScore = top[0]?.score ?? 0;
  const headerLines = [
    `ATRIBUTOS QUE PIDIÓ EL CLIENTE: ${requested.join(", ")}.`,
    ...(softCount > 0 && bestScore < softCount
      ? [
          "IMPORTANTE: ningún producto del catálogo cumple TODOS los atributos a la vez. Los productos de abajo son las alternativas REALES más cercanas: presenta las mejores opciones y di con honestidad qué cumple y qué NO cumple cada una (según las anotaciones «Cumple / No consta»). NO digas que no hay productos ni que no tienes información.",
        ]
      : []),
  ];

  const detailTexts: string[] = [];
  for (const card of cards.slice(0, MAX_CONTEXT_PRODUCTS)) {
    const text = await productDetailText(card, locale);
    if (text) detailTexts.push(text);
  }

  const listing = top
    .map((s) => {
      const notes: string[] = [];
      if (s.matched.length > 0) notes.push(`Cumple: ${s.matched.join(", ")}`);
      if (s.missing.length > 0) notes.push(`No consta: ${s.missing.join(", ")}`);
      return `- ${s.card.name} (SKU ${s.card.sku}, ${s.card.brand}) — precio público $${s.card.price.toFixed(2)} — ${s.card.url}${notes.length ? ` [${notes.join(" · ")}]` : ""}`;
    })
    .join("\n");

  const contextText = [
    ...headerLines,
    "PRODUCTOS DEL CATÁLOGO QUE MEJOR CUMPLEN LO PEDIDO (datos reales, precios públicos):",
    listing,
    ...(detailTexts.length
      ? ["", "FICHAS DE LOS PRIMEROS RESULTADOS:", ...detailTexts]
      : []),
  ].join("\n");

  return { cards, contextText };
}

/**
 * Busca en el catálogo vivo lo relacionado con el mensaje y devuelve las
 * tarjetas (para el widget) y el texto de contexto (para el modelo).
 * Primero intenta la recuperación por atributos; si no hay atributos o no
 * produce resultados, cae a la búsqueda por palabras clave de siempre.
 */
export async function buildChatCatalogContext(
  message: string,
  locale: Locale,
  historyTexts: string[] = [],
): Promise<ChatCatalogContext> {
  try {
    const byAttributes = await attributeSearch(message, historyTexts, locale);
    if (byAttributes && byAttributes.cards.length > 0) return byAttributes;
  } catch (error) {
    console.error("[chat] fallo la búsqueda por atributos:", error);
  }

  const cards = await searchCards(message, locale);
  if (cards.length === 0) {
    return { cards, contextText: "" };
  }
  return buildContextFromCards(cards, locale);
}
