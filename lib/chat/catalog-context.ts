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
 *
 * UNIVERSO Y EVIDENCIA (regla de Jose: «debe saber todos los datos de la
 * tienda»): la búsqueda cubre TODOS los productos activos, sin exclusiones
 * por marca (la marca solo acota cuando el cliente la pide), y la
 * puntuación de cada candidato se hace contra su registro COMPLETO:
 * nombre ES/EN, marca, tipo, descripción ES y EN íntegras, ficha técnica
 * completa (specifications y specifications_en, sin truncar), precio
 * público y los nombres de sus compatibilidades/accesorios documentados.
 * Lo único recortado es el texto que se le pasa al modelo de los pocos
 * candidatos ya elegidos, nunca la evidencia con la que se puntúa.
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

/**
 * Relevancia mínima de una sugerencia del buscador frente a la consulta
 * que la trajo: el nombre, el SKU, la marca o la categoría del producto
 * deben compartir al menos una palabra con contenido de la consulta.
 * Sin esta puerta, el buscador devuelve relleno genérico (grabadores
 * para una pregunta de motores de portón) y el widget lo pega como
 * tarjetas aunque la respuesta diga que no hay información.
 */
function suggestionMatchesQuery(
  query: string,
  product: { title: string; sku: string; brand: string; category: string | null },
): boolean {
  const haystack = scoringText(
    `${product.title} ${product.sku} ${product.brand} ${product.category ?? ""}`,
  );
  const words = haystack.split(/\s+/);
  const normalizedQuery = scoringText(query);
  // Frase completa (solo si la consulta trae más de una palabra).
  if (
    normalizedQuery.includes(" ") &&
    normalizedQuery.length >= 3 &&
    haystack.includes(normalizedQuery)
  ) {
    return true;
  }
  const tokens = normalizedQuery
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return tokens.some((token) => {
    // Tokens tipo SKU/modelo (con dígito): coincidencia por subcadena.
    if (/\d/.test(token)) return haystack.includes(token);
    // Palabras: coincidencia de palabra completa o su plural. La
    // subcadena libre aceptaba «motor» dentro de «motorizado» y pegaba
    // cámaras de lente motorizado a una pregunta de motores de portón.
    return words.some(
      (w) => w === token || w === `${token}s` || w === `${token}es`,
    );
  });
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
        if (!suggestionMatchesQuery(query, product)) continue;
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
      "Tarjeta: el cliente ve este producto en una tarjeta con foto, precio y enlace bajo tu respuesta; no escribas su URL.",
    ];
    if (description) lines.push(`Descripción: ${description}`);
    if (specs) lines.push(`Ficha técnica oficial: ${specs}`);

    const accessories = await listAccessoryStorefrontProducts(card.id);
    if (accessories.length > 0) {
      const accText = accessories
        .slice(0, 6)
        .map((acc) => {
          const accName = storefrontProductDisplayName(acc, locale);
          return `${accName} (SKU ${acc.sku}, $${acc.price_client.toFixed(2)})`;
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
type ProductKind = "camera" | "kit" | "nvr" | "dvr" | "gate";
type Technology = "ip" | "analog";
type GateType = "sliding" | "swing";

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
  capacityKg: number | null;
  gateType: GateType | null;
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
    capacityKg: null,
    gateType: null,
  };
}

/**
 * Vocabulario del oficio para automatización de accesos: el cliente dice
 * «motor» y «portón», pero el catálogo (CAME y otros) nombra los mismos
 * productos «operador», «automatismo» o «motorreductor», y distingue
 * corredera/deslizante frente a batiente/abatible. Sin esta expansión la
 * familia entera quedaba invisible para el chat.
 */
const GATE_KIND_RE =
  /\bmotor(?:es)?\b|motorreductor|operador|automatismo|porton|corredera|corrediz|batiente|abatible|deslizante|\bgate\b|\bopener\b/;
const GATE_TYPE_RES: Record<GateType, RegExp> = {
  sliding: /corredera|corrediz|deslizante|sliding/,
  swing: /batiente|abatible|swing/,
};

function parseCapacityKg(text: string): number | null {
  const match = text.match(/(\d{2,4})\s*(?:kg|kilos?|kilogramos?)\b/);
  if (!match) return null;
  const value = parseInt(match[1], 10);
  return Number.isFinite(value) && value > 0 ? value : null;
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

  if (GATE_KIND_RE.test(t)) {
    // Familia portones primero: «motor para portón» no debe caer en las
    // ramas de video aunque el historial venga hablando de cámaras.
    attrs.kind = "gate";
    if (GATE_TYPE_RES.sliding.test(t)) attrs.gateType = "sliding";
    else if (GATE_TYPE_RES.swing.test(t)) attrs.gateType = "swing";
    attrs.capacityKg = parseCapacityKg(t);
  } else if (/\bkit\b/.test(t) || /sistema de camaras/.test(t) || /paquete de camaras/.test(t)) {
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

  // Si el mensaje actual abre un tema nuevo (pide explícitamente una
  // familia: portones, un kit, un grabador…), los atributos del historial
  // pertenecen al tema anterior y NO se heredan: heredarlos fue lo que
  // hizo que «un motor para portón» se buscara como si fuera una cámara.
  // Sin familia explícita en el mensaje, el historial rellena lo que
  // falta (seguimientos tipo «la quiero IP», «¿y la más barata?»).
  const topicReset = current.kind !== null;
  const merged: PartialAttributes = topicReset
    ? { ...current, brandNames: [] }
    : {
        brandNames: [],
        resolutionMp: current.resolutionMp ?? fromHistory.resolutionMp,
        colorNight: current.colorNight || fromHistory.colorNight,
        audio: current.audio || fromHistory.audio,
        format: current.format ?? fromHistory.format,
        kind: current.kind ?? fromHistory.kind,
        channels: current.channels ?? fromHistory.channels,
        poe: current.poe || fromHistory.poe,
        technology: current.technology ?? fromHistory.technology,
        capacityKg: current.capacityKg ?? fromHistory.capacityKg,
        gateType: current.gateType ?? fromHistory.gateType,
      };

  let brandIds: string[] = [];
  let brandLabels: string[] = [];
  try {
    const brands = await listStoreBrands();
    const inCurrent = detectBrands(message, brands);
    const inHistory = detectBrands(historyTexts.join(" "), brands);
    // Con cambio de tema, la marca también se reinicia: heredar la marca
    // del tema anterior (Hikvision tras hablar de cámaras) acotaba la
    // evidencia de portones a una marca que no vende portones y dejaba
    // la búsqueda nueva sin ningún candidato.
    const picked =
      topicReset || inCurrent.ids.length > 0 ? inCurrent : inHistory;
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
    merged.technology !== null ||
    merged.capacityKg !== null ||
    merged.gateType !== null;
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
  /** Nombres de compatibilidades/accesorios documentados (evidencia). */
  accessoryNames?: string;
};

/**
 * Carga en bloque las compatibilidades documentadas de todo el pool y
 * deja sus nombres como evidencia puntuable en cada fila: un atributo
 * puede constar solo porque el accesorio documentado lo aporta.
 */
async function attachAccessoryNames(rows: PoolRow[]): Promise<void> {
  if (rows.length === 0) return;
  try {
    const admin = createSupabaseAdminClient();
    const { data: links } = await admin
      .from("product_accessories")
      .select("product_id, accessory_product_id")
      .in(
        "product_id",
        rows.map((r) => r.id),
      )
      .limit(2000);
    if (!links || links.length === 0) return;
    const accessoryIds = [
      ...new Set(
        (links as Array<{ accessory_product_id: string }>).map((l) =>
          String(l.accessory_product_id),
        ),
      ),
    ];
    const { data: accProducts } = await admin
      .from("products")
      .select("id, name, name_en")
      .in("id", accessoryIds);
    const nameById = new Map<string, string>(
      ((accProducts ?? []) as Array<{ id: string; name: string; name_en: string | null }>).map(
        (p) => [String(p.id), `${p.name} ${p.name_en ?? ""}`],
      ),
    );
    const byProduct = new Map<string, string[]>();
    for (const link of links as Array<{
      product_id: string;
      accessory_product_id: string;
    }>) {
      const name = nameById.get(String(link.accessory_product_id));
      if (!name) continue;
      const list = byProduct.get(String(link.product_id)) ?? [];
      list.push(name);
      byProduct.set(String(link.product_id), list);
    }
    for (const row of rows) {
      const names = byProduct.get(row.id);
      if (names && names.length > 0) row.accessoryNames = names.join(" ");
    }
  } catch (error) {
    console.error("[chat] fallo cargando compatibilidades del pool:", error);
  }
}

const POOL_SELECT =
  "id, sku, name, name_en, slug, price_client, description, description_en, specifications, specifications_en, brand_id, brands ( name, name_en ), brand_types ( name, name_en ), product_images ( url, is_primary, sort_order )";

/**
 * Filtro OR de ilike sobre el registro completo (nombre, descripción y
 * ficha, en español E inglés) para un grupo de términos: la evidencia no
 * puede depender de en qué idioma quedó escrita la ficha del producto.
 */
function orIlike(terms: string[]): string {
  const parts: string[] = [];
  for (const term of terms) {
    for (const column of [
      "name",
      "name_en",
      "description",
      "description_en",
      "specifications",
      "specifications_en",
    ]) {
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
  if (attrs.kind === "gate") {
    // Sinónimos del oficio: el cliente dice «motor» y el catálogo dice
    // «operador» / «automatismo» / «motorreductor».
    groups.push(
      orIlike(["operador", "automatismo", "motorreductor", "motor"]),
    );
    if (attrs.gateType === "sliding") {
      groups.push(orIlike(["corredera", "corrediz", "deslizante"]));
    }
    if (attrs.gateType === "swing") {
      groups.push(orIlike(["batiente", "abatible"]));
    }
  }
  if (attrs.capacityKg !== null) {
    // La capacidad vive en el nombre, la descripción o la ficha
    // («hojas de hasta 3 m que pesen hasta 400 kg»).
    groups.push(
      orIlike([`${attrs.capacityKg} kg`, `${attrs.capacityKg}kg`]),
    );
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
  /** Exceso de capacidad sobre lo pedido (0 si no se pidió capacidad). */
  capacityDelta: number;
};

/** ¿El producto es de la familia de automatización de portones? */
function isGateProduct(nameText: string, typeText: string): boolean {
  const strong =
    /operador|automatismo|motorreductor|porton|corredera|corrediz|batiente|abatible|deslizante/;
  if (strong.test(nameText) || strong.test(typeText)) return true;
  // «Motor» a secas también vale, pero una barrera de estacionamiento no
  // es un motor de portón aunque lleve motor.
  if (/\bmotor\b/.test(nameText) && !/barrera|barrier/.test(nameText)) {
    return true;
  }
  return false;
}

/** Capacidades en kg declaradas en un texto («hasta 400 kg», «600kg»). */
function extractKgValues(text: string): number[] {
  return [...text.matchAll(/(\d{2,4})\s*kg\b/g)].map((m) =>
    parseInt(m[1], 10),
  );
}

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
      row.accessoryNames ?? "",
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
            : attrs.kind === "gate"
              ? isGateProduct(nameText, typeText)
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

  // Capacidad de carga (portones): cumple el operador cuya capacidad
  // declarada alcanza o supera lo pedido; entre los que cumplen manda
  // el más justo (menor exceso), no el más grande.
  let capacityDelta = 0;
  if (attrs.capacityKg !== null) {
    const capable = extractKgValues(fullText).filter(
      (v) => v >= (attrs.capacityKg as number),
    );
    const ok = capable.length > 0;
    capacityDelta = ok
      ? Math.min(...capable) - attrs.capacityKg
      : Number.POSITIVE_INFINITY;
    track(
      ok,
      locale === "en"
        ? `${attrs.capacityKg} kg capacity`
        : `capacidad de ${attrs.capacityKg} kg`,
      extractKgValues(nameText).includes(attrs.capacityKg),
      true,
    );
  }
  if (attrs.gateType) {
    const typeRe = GATE_TYPE_RES[attrs.gateType];
    track(
      typeRe.test(fullText),
      attrs.gateType === "sliding"
        ? locale === "en"
          ? "sliding"
          : "corredera"
        : locale === "en"
          ? "swing"
          : "batiente",
      typeRe.test(nameText) || typeRe.test(typeText),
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
    capacityDelta,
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
    (attrs.technology ? 1 : 0) +
    (attrs.capacityKg !== null ? 1 : 0) +
    (attrs.gateType ? 1 : 0);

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

  const poolRows = data as unknown as PoolRow[];
  await attachAccessoryNames(poolRows);

  const scored: ScoredProduct[] = [];
  for (const row of poolRows) {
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
      b.score - a.score ||
      a.capacityDelta - b.capacityDelta ||
      b.nameHits - a.nameHits ||
      a.card.price - b.card.price,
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
  if (attrs.kind === "gate")
    requested.push(
      locale === "en"
        ? "electric gate motor/operator"
        : "motor/operador para portón eléctrico",
    );
  if (attrs.gateType === "sliding")
    requested.push(locale === "en" ? "sliding" : "corredera");
  if (attrs.gateType === "swing")
    requested.push(locale === "en" ? "swing" : "batiente");
  if (attrs.capacityKg !== null) requested.push(`${attrs.capacityKg} kg`);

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
