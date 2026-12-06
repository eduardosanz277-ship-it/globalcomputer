import "server-only";

import type { Locale } from "@/components/i18n/translations";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import {
  buildWeakViews,
  embedImage,
  isImageEmbedConfigured,
} from "@/lib/chat/image-embed";
import {
  catalogFamilyOf,
  FAMILY_COMPAT,
  normalizeBrandKey,
  type CatalogFamily,
} from "@/lib/chat/image-family";
import {
  readPhotoMerged,
  type PhotoFamily,
  type PhotoRead,
} from "@/lib/chat/image-vision";
import { checkRateLimit, getClientIp } from "@/lib/chat/rate-limit";
import type { ChatProductCard } from "@/lib/chat/catalog-context";
import { getStorefrontProductsInOrder } from "@/modules/catalog/storefront-catalog.service";
import {
  storefrontLocalizedText,
  storefrontPrimaryImageUrl,
  storefrontProductDisplayName,
  type StorefrontProduct,
} from "@/modules/catalog/storefront-product.shared";

/**
 * Búsqueda por foto: embebe la foto del cliente y devuelve las
 * coincidencias del catálogo activo ordenadas de mayor a menor
 * parecido. Solo precios públicos; la foto del cliente se procesa en
 * memoria y nunca se guarda ni se publica.
 *
 * MECANISMO (corregido el 2026-12-06 tras dos fallos en vivo de Jose; la
 * versión anterior embebía solo la imagen completa con un umbral único
 * de 0.85 y devolvía vacío ante fotos reales de cliente):
 *
 * - MODO FUERTE: si la imagen completa alcanza una coincidencia fuerte
 *   (≥ 0.90; las fotos limpias, de otro ángulo o instaladas del catálogo
 *   puntúan 0.93–1.00 contra su familia), manda la imagen completa con
 *   el umbral fuerte histórico (0.85). Comportamiento probado, sin
 *   cambios.
 * - MODO DÉBIL: si la imagen completa no llega a 0.90, la foto es de la
 *   clase «cliente real» (la caja del producto en un estante, un
 *   pantallazo de una ficha, una escena cargada, el producto en la
 *   mano): el embedding completo queda dominado por el entorno
 *   (medido: caja PTZ 0.77, pantallazo de kit 0.64, caja turret en la
 *   mano 0.63–0.70 según el encuadre, con la familia correcta arriba
 *   pero bajo el umbral). El SERVIDOR genera las vistas desde la foto
 *   completa (recortes centrales 80%/65% y cuadrantes del 62%, donde
 *   cae el producto cuando no está centrado) y se fusiona por MÁXIMO
 *   por producto entre todas las vistas, con un suelo de parecidos de
 *   0.65. Con datos: el pantallazo del kit KIT-IPC-D3683WD-RB-N
 *   encuentra su producto exacto primero con el recorte del 65%
 *   (0.8389; el mejor cuadrante contra un kit equivocado llega a
 *   0.787, por debajo), la caja PTZ devuelve PTZ Hikvision speed dome
 *   arriba (0.77) y la caja turret en la mano devuelve su familia
 *   turret (0.72 en encuadre cerrado, 0.67 vía cuadrante en el
 *   alejado). Los recortes cerrados (50%/35%) se midieron y se
 *   descartaron: inflan parecidos de otra unidad (0.90 contra el kit
 *   equivocado) y degradan las fotos limpias.
 * - VACÍO HONESTO: una foto de algo que la tienda no vende puntúa como
 *   máximo 0.37 en cualquier vista (medido con una foto de un perro),
 *   muy por debajo del suelo débil de 0.70: sigue devolviendo vacío.
 * - SIN ERROR GENÉRICO POR UNA VISTA (segunda corrección del
 *   2026-12-06, fallo en vivo de las 09:09): la foto original del
 *   iPhone de Jose superaba el límite de 16 Mpx del proveedor y la
 *   vista completa era un punto único de fallo: la búsqueda moría con
 *   error aunque los recortes eran válidos. Ahora toda imagen se
 *   normaliza antes de embeber (lib/chat/image-embed.ts: máximo
 *   2048 px por lado, orientación EXIF horneada) y cada vista degrada
 *   por separado: si una falla, la búsqueda sigue con las demás.
 * - CAPA DE LECTURA + COHERENCIA DE FAMILIA (cuarta corrección del
 *   2026-12-06, incidente n.º 3): la batería oficial de Jose (13 fotos
 *   reales suyas, archivos completos) demostró que el embedding solo
 *   tiene tres fallos estructurales: (1) las cajas blancas con el
 *   producto impreso en blanco sobre blanco (Ajax Curtain Outdoor)
 *   puntúan CERO en todas las vistas aunque el modelo exacto está
 *   activo e indexado, porque casi no hay señal visual — pero la caja
 *   trae el NOMBRE impreso legible; (2) turret se confunde con bullet
 *   y fisheye (los dos SKU OCB con la foto duplicada encabezaban las
 *   consultas turret de Jose a 0.8365); (3) el ranking admite intrusos
 *   de otra familia (una estación de puerta como «parecido» de una
 *   PTZ al 0.6663, un NVR y un módulo CAME por encima del videoportero
 *   Epcom fotografiado). La capa nueva (lib/chat/image-vision.ts) lee
 *   la foto con el modelo de visión: texto impreso (nombre, modelo,
 *   serie), marca visible y familia del producto fotografiado. Con
 *   esa lectura el servicio (a) busca por TEXTO en el catálogo como
 *   vía adicional — el modelo exacto impreso en la caja manda — y
 *   (b) FILTRA los candidatos visuales por coherencia de familia
 *   antes de mostrarlos: lo que no comparte la familia identificada
 *   no se muestra, y si tras el filtro no queda nada de la familia,
 *   el resultado es el vacío honesto (con lectura segura) o el
 *   comportamiento anterior (lectura insegura, para no romper casos
 *   que hoy pasan). Dentro de la familia, la marca identificada
 *   ordena primero. Los candidatos de la familia correcta por debajo
 *   del suelo visual bajan a un suelo relajado (0.50) SOLO cuando la
 *   lectura es segura: es lo que permite que un pantallazo de una
 *   caja PTZ devuelva PTZ y jamás un intercomunicador. Si la lectura
 *   falla, la búsqueda sigue solo con la vía visual, como antes.
 * - ENDURECIMIENTO FINAL (2026-12-06, batería completa de Jose, 19
 *   fotos + 5 fotos nuevas transformadas como cliente, tres corridas
 *   seguidas): (a) CONCORDANCIA DE ATRIBUTOS — dentro de la familia,
 *   los candidatos cuyo nombre oficial (ES+EN) contiene las frases
 *   impresas leídas (p. ej. «two way audio», «3k», «wise isp»)
 *   ordenan por encima del coseno crudo; una frase solo pesa si es
 *   rara en la familia (≤15%) y no es vocabulario de forma de la
 *   propia familia («speed dome» en PTZ no es atributo de ningún
 *   modelo); los tokens sueltos solo salen de fragmentos cortos
 *   (≤3 palabras): la prosa y los eslóganes de la caja no aportan
 *   tokens. (b) POOL ÚNICO — texto y familia se ordenan juntos por
 *   evidencia (identidad por modelo dentro de la familia; familia
 *   por marca, atributos y parecido; texto fuera de familia al
 *   final): la coincidencia de nombre «TURBO HD» (una plataforma)
 *   ya no queda fijada sobre el producto de la caja. (c) SIN MARCA
 *   LEÍDA, el censo exacto cubre el catálogo completo siempre (el
 *   producto en la mano, sin logotipo, no puede depender del RPC
 *   aproximado). (d) Las piezas de automatización (caja de
 *   cimentación, cremallera, panel de control…) se clasifican como
 *   accesorios en lib/chat/image-family.ts: un operador instalado
 *   ya no devuelve sus piezas como si fueran el operador.
 * - REFERENCIA IMPRESA PRIMERO (sexta corrección del 2026-12-06,
 *   orden directa de Jose: «si la foto tiene la referencia del
 *   producto, la imagen tome la referencia y busque exactamente»):
 *   la batería final dejó el exacto tercero en tres cajas con el
 *   modelo impreso y legible (PTZ DS-2SE4C425MWG-E/14, PIR
 *   DS-PDP15P-EG2-WB y el kit base EK-S31P8DLT46), porque la vía de
 *   texto lo traía como una coincidencia más y la similitud visual
 *   de los hermanos ordenaba por encima. Ahora la referencia leída
 *   (el modelo de la lectura y cualquier fragmento visible que sea,
 *   entero, un SKU) se resuelve contra TODOS los SKU activos con
 *   claves normalizadas (resolveReferenceMatches): igualdad exacta
 *   → rango 0; distancia de edición dentro de la tolerancia ya
 *   existente y candidato inequívoco → rango 1. Los rangos 0 y 1
 *   son la primera llave de orden en la selección, por encima de
 *   grupo, marca, atributos y parecido. Sin coincidencia de
 *   referencia, nada cambia; un empate difuso sin desempate no fija
 *   a nadie (prohibido forzar por parecido de texto débil).
 */

export class ImageSearchNotConfiguredError extends Error {
  readonly code = "IMAGE_SEARCH_NOT_CONFIGURED" as const;
  constructor() {
    super("IMAGE_SEARCH_NOT_CONFIGURED");
    this.name = "ImageSearchNotConfiguredError";
  }
}

export class ImageSearchRateLimitError extends Error {
  readonly code = "RATE_LIMIT" as const;
  constructor() {
    super("RATE_LIMIT");
    this.name = "ImageSearchRateLimitError";
  }
}

export class ImageSearchProviderError extends Error {
  readonly code = "IMAGE_SEARCH_PROVIDER" as const;
  constructor() {
    super("IMAGE_SEARCH_PROVIDER");
    this.name = "ImageSearchProviderError";
  }
}

export type ImageSearchResultCard = ChatProductCard & {
  similarity: number | null;
  highlights: string[];
};

export type ImageSearchResult = {
  results: ImageSearchResultCard[];
  total: number;
  distinguishingQuestion: string | null;
};

const MAX_MATCHES = 100;

/** Tope de resultados del modo débil: parecidos útiles, no el catálogo. */
const WEAK_MAX_RESULTS = 40;

/**
 * Piso de consulta al RPC: se pide la lista amplia (0.30) y el corte por
 * modo se decide en código con los datos de todas las vistas.
 */
const RPC_FLOOR = 0.3;

/**
 * Si la mejor coincidencia de la imagen completa llega a 0.90, la foto
 * es «limpia» (producto reconocible en todo el encuadre) y manda el modo
 * fuerte. Medido 2026-12-06: fotos limpias/de otro ángulo/instaladas
 * puntúan 0.93+ en imagen completa; caja en estante 0.77–0.81 y
 * pantallazo 0.64 quedan por debajo y pasan al modo débil.
 */
const STRONG_TRIGGER_SIMILARITY = 0.9;

/**
 * Suelo relajado para candidatos de la FAMILIA CORRECTA cuando la
 * lectura por visión es segura: la familia identificada manda sobre el
 * parecido crudo (un pantallazo anidado de una caja PTZ deja a las PTZ
 * reales en la banda 0.50–0.65, mientras el intruso de otra familia
 * llegaba a 0.6663 y encabezaba). Por debajo de 0.50 ni la familia
 * salva el parecido: es ruido.
 */
const RELAXED_FAMILY_FLOOR = 0.5;

/** Confianza mínima de la lectura para activar filtro y vía de texto. */
const VISION_MIN_CONFIDENCE = 0.55;

/** Confianza a partir de la cual un filtro vacío es vacío honesto. */
const VISION_HONEST_EMPTY_CONFIDENCE = 0.8;

function minSimilarity(): number {
  const raw = Number(process.env.IMAGE_SEARCH_MIN_SIMILARITY);
  // 0.85: por debajo de ~0.85 el modelo devuelve "parecidos" débiles de otro
  // formato (una turret real devolvía bullets a 0.79-0.80 con el índice
  // incompleto); con el índice completo los aciertos legítimos del
  // catálogo puntúan 0.90+ incluso con otra foto del modelo.
  return Number.isFinite(raw) && raw > 0 && raw < 1 ? raw : 0.85;
}

function weakMinSimilarity(): number {
  const raw = Number(process.env.IMAGE_SEARCH_WEAK_MIN_SIMILARITY);
  // 0.65: suelo del modo débil (fotos de caja/pantallazo/escena/en la
  // mano). Mediciones del 2026-12-06 con las vistas del servidor: la
  // familia correcta de las consultas reales puntúa 0.71–0.84 en
  // encuadres normales (caja PTZ 0.77, pantallazo del kit 0.84,
  // videoportero en la mano 0.73) y 0.66–0.67 en el encuadre más duro
  // medido (la caja turret alejada, rescatada por el cuadrante donde
  // cae el producto); una foto de algo que la tienda no vende llega
  // como máximo a 0.37 en cualquier vista (perro: ≤0.11 en completa y
  // recortes, 0.26 en su peor cuadrante). La banda 0.37–0.62 está
  // vacía: el suelo admite la familia real sin acercarse al ruido.
  return Number.isFinite(raw) && raw > 0 && raw < 1 ? raw : 0.65;
}

const HIGHLIGHT_GENERAL_RE =
  /resoluci|megap[ií]xel|lente|lens|zoom|tipo|type|focal|apertura|aperture|sensor|montura|mount/i;

function buildHighlights(
  product: StorefrontProduct,
  locale: Locale,
): string[] {
  const highlights: string[] = [];
  const typeName = product.category_name
    ? storefrontLocalizedText(locale, product.category_name, product.category_name_en)
    : null;
  if (typeName) highlights.push(typeName);

  const specifics = product.characteristic_specifics ?? [];
  const preferred = specifics.filter((s) =>
    HIGHLIGHT_GENERAL_RE.test(`${s.general_name} ${s.general_name_en ?? ""}`),
  );
  const rest = specifics.filter((s) => !preferred.includes(s));
  for (const specific of [...preferred, ...rest]) {
    if (highlights.length >= 3) break;
    if (!specific.value) continue;
    const label = storefrontLocalizedText(
      locale,
      specific.name,
      specific.name_en,
    );
    const entry = `${label}: ${specific.value}`;
    if (!highlights.includes(entry)) highlights.push(entry);
  }
  return highlights;
}

/**
 * Cuando los primeros candidatos se parecen mucho entre sí, formula una
 * pregunta que los distingue usando diferencias REALES de sus fichas
 * (p. ej. lente fijo o motorizado). Sin diferencias documentadas, null.
 */
function buildDistinguishingQuestion(
  top: Array<{ product: StorefrontProduct; similarity: number }>,
  locale: Locale,
): string | null {
  if (top.length < 2) return null;
  const [first, second] = top;
  if (first.similarity - second.similarity > 0.02) return null;

  const close = top
    .filter((item) => first.similarity - item.similarity <= 0.02)
    .slice(0, 4);
  if (close.length < 2) return null;

  const generalOrder: string[] = [];
  const valuesByGeneral = new Map<string, Map<string, Set<string>>>();
  for (const { product } of close) {
    for (const specific of product.characteristic_specifics ?? []) {
      if (!specific.value) continue;
      const general = storefrontLocalizedText(
        locale,
        specific.general_name,
        specific.general_name_en,
      );
      if (!valuesByGeneral.has(general)) {
        valuesByGeneral.set(general, new Map());
        generalOrder.push(general);
      }
      const byProduct = valuesByGeneral.get(general)!;
      if (!byProduct.has(product.id)) byProduct.set(product.id, new Set());
      byProduct.get(product.id)!.add(specific.value);
    }
  }

  const preferredOrder = generalOrder.sort((a, b) => {
    const score = (name: string) => (HIGHLIGHT_GENERAL_RE.test(name) ? 0 : 1);
    return score(a) - score(b);
  });

  for (const general of preferredOrder) {
    const byProduct = valuesByGeneral.get(general)!;
    if (byProduct.size < 2) continue;
    const distinct = new Set<string>();
    for (const values of byProduct.values()) {
      for (const value of values) {
        if (value.length <= 40) distinct.add(value);
      }
    }
    if (distinct.size < 2 || distinct.size > 3) continue;
    const options = [...distinct];
    const list =
      options.length === 2
        ? options.join(locale === "en" ? " or " : " o ")
        : `${options.slice(0, -1).join(", ")}${locale === "en" ? " or " : " o "}${options[options.length - 1]}`;
    return locale === "en"
      ? `To help you narrow it down: does the one in your photo have ${general.toLowerCase()} ${list}?`
      : `Para ayudarte a cerrar la elección: ¿la de tu foto tiene ${general.toLowerCase()} ${list}?`;
  }
  return null;
}

type MatchRow = { product_id: string; similarity: number };

async function matchRows(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  embedding: number[],
): Promise<MatchRow[]> {
  const { data, error } = await admin.rpc("match_product_images", {
    p_embedding: `[${embedding.join(",")}]`,
    p_min_similarity: RPC_FLOOR,
    p_limit: MAX_MATCHES,
  });
  if (error) {
    // Sin la migración aplicada (o sin embeddings indexados) la búsqueda
    // no puede responder: se reporta como no configurada, sin inventar.
    console.error("[image-search] RPC match_product_images falló:", error.message);
    throw new ImageSearchNotConfiguredError();
  }
  return (data ?? []) as MatchRow[];
}

/* ------------------------------------------------------------------ */
/* Metadatos de familia/marca de los candidatos                        */
/* ------------------------------------------------------------------ */

type CandidateMeta = {
  id: string;
  sku: string;
  name: string;
  /** Nombre ES + EN tal como se combinó para derivar la familia. */
  combinedName: string;
  active: boolean;
  brandName: string | null;
  brandKey: string | null;
  typeSlug: string | null;
  family: CatalogFamily;
};

async function hydrateCandidateMeta(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  ids: string[],
): Promise<Map<string, CandidateMeta>> {
  const meta = new Map<string, CandidateMeta>();
  const unique = [...new Set(ids)];
  if (unique.length === 0) return meta;
  const productRows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < unique.length; i += 150) {
    const chunk = unique.slice(i, i + 150);
    const { data, error } = await admin
      .from("products")
      .select("id, sku, name, name_en, brand_id, brand_type_id, active")
      .in("id", chunk);
    if (error) {
      console.error("[image-search] metadatos de candidatos fallaron:", error.message);
      return meta;
    }
    productRows.push(...((data ?? []) as Array<Record<string, unknown>>));
  }
  const brandIds = [...new Set(productRows.map((r) => String(r.brand_id ?? "")).filter(Boolean))];
  const typeIds = [...new Set(productRows.map((r) => String(r.brand_type_id ?? "")).filter(Boolean))];
  const brandNameById = new Map<string, string>();
  if (brandIds.length > 0) {
    const { data } = await admin.from("brands").select("id, name").in("id", brandIds);
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      brandNameById.set(String(row.id), String(row.name ?? ""));
    }
  }
  const typeSlugById = new Map<string, string>();
  if (typeIds.length > 0) {
    const { data } = await admin.from("brand_types").select("id, slug").in("id", typeIds);
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      typeSlugById.set(String(row.id), String(row.slug ?? ""));
    }
  }
  for (const row of productRows) {
    const id = String(row.id);
    const brandName = brandNameById.get(String(row.brand_id ?? "")) ?? null;
    const typeSlug = typeSlugById.get(String(row.brand_type_id ?? "")) ?? null;
    const combinedName = `${String(row.name ?? "")} ${String(row.name_en ?? "")}`;
    meta.set(id, {
      id,
      sku: String(row.sku ?? ""),
      name: String(row.name ?? ""),
      combinedName,
      active: row.active === true,
      brandName,
      brandKey: normalizeBrandKey(brandName),
      typeSlug,
      family: catalogFamilyOf(typeSlug, combinedName),
    });
  }
  return meta;
}

/* ------------------------------------------------------------------ */
/* Vía de texto: lo impreso en la caja contra el catálogo              */
/* ------------------------------------------------------------------ */

type TextMatch = {
  id: string;
  kind: "model" | "name" | "series";
  /** El SKU del producto coincide exactamente con el modelo leído. */
  exactSku: boolean;
  /** El producto pertenece a la familia identificada en la foto. */
  familyMatch: boolean;
  /**
   * Rango de REFERENCIA impresa (sexta corrección, orden de Jose del
   * 2026-12-06): 0 = el SKU del producto ES la referencia leída en la
   * foto (igualdad tras normalizar guiones/mayúsculas, también sin el
   * prefijo KIT- del SKU); 1 = coincide dentro de la tolerancia de
   * lectura existente (distancia de edición pequeña) y es el único
   * candidato a esa distancia mínima; 2 = sin coincidencia de
   * referencia. Los rangos 0 y 1 ordenan PRIMERO en la selección,
   * por encima de la similitud visual.
   */
  refRank: number;
};

function normalizeModelKey(raw: string): string {
  return raw.replace(/[^a-z0-9]/gi, "").toUpperCase();
}

function ilikePattern(raw: string): string | null {
  const cleaned = raw.replace(/[%_,()]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned.length >= 4 ? `%${cleaned}%` : null;
}

async function queryTextCandidates(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  pattern: string,
): Promise<string[]> {
  const { data, error } = await admin
    .from("products")
    .select("id")
    .eq("active", true)
    .or(`sku.ilike.${pattern},name.ilike.${pattern},name_en.ilike.${pattern}`)
    .limit(25);
  if (error) {
    console.error("[image-search] búsqueda por texto falló:", error.message);
    return [];
  }
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => String(r.id));
}

/**
 * Busca en el catálogo lo que la lectura leyó en la foto. Disciplina:
 * - Coincidencia de MODELO (SKU o nombre): es identidad; manda siempre
 *   y no la veta la familia (la taxonomía puede fallar, el modelo
 *   impreso no). La marca leída ordena entre varias.
 * - Coincidencia de NOMBRE o SERIE: exige la marca leída (si la hay) y
 *   la familia identificada (si la hay); si el pase estricto queda
 *   vacío, se relaja primero la familia y luego la marca, en ese orden.
 */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 99;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

/**
 * Respaldo difuso del modelo leído: la lectura OCR confunde a veces un
 * carácter (medido: «EK-S31P8DLT46» leído «EK-S31P8DLT4G», 6→G, y la
 * búsqueda exacta quedaba vacía). Si el modelo exacto no aparece, se
 * comparan las claves normalizadas de los SKU de la marca leída (o de
 * todo el catálogo) por distancia de edición pequeña. Solo se aceptan
 * distancias inequívocas (≤1 en códigos cortos, ≤2 en largos).
 */
async function fuzzyModelCandidates(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  read: PhotoRead,
): Promise<string[]> {
  if (!read.modelText) return [];
  const target = normalizeModelKey(read.modelText);
  if (target.length < 6) return [];
  const maxDistance = target.length >= 11 ? 2 : 1;
  const brandKey = normalizeBrandKey(read.brand);
  const rows: Array<Record<string, unknown>> = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin
      .from("products")
      .select("id, sku, brands(name)")
      .eq("active", true)
      .range(from, from + pageSize - 1);
    if (error || !data) break;
    const batch = data as Array<Record<string, unknown>>;
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  const scored: Array<{ id: string; distance: number; brandMatch: boolean }> = [];
  for (const row of rows) {
    const rawKey = normalizeModelKey(String(row.sku ?? ""));
    // Los kits llevan el modelo raíz en el SKU con prefijo (KIT-…):
    // se compara también sin el prefijo, porque la lectura suele
    // traer el modelo raíz de la ficha o de la caja.
    const skuKey = rawKey.startsWith("KIT") ? rawKey.slice(3) : rawKey;
    if (Math.abs(skuKey.length - target.length) > maxDistance) continue;
    const distance = levenshtein(skuKey, target);
    if (distance > maxDistance) continue;
    const brandName = (row.brands as { name?: string } | null)?.name ?? null;
    scored.push({
      id: String(row.id),
      distance,
      brandMatch: brandKey != null && normalizeBrandKey(brandName) === brandKey,
    });
  }
  scored.sort((a, b) => {
    if (a.brandMatch !== b.brandMatch) return a.brandMatch ? -1 : 1;
    return a.distance - b.distance;
  });
  return scored.slice(0, 8).map((entry) => entry.id);
}

/**
 * REFERENCIA IMPRESA (sexta corrección, 2026-12-06, orden directa de
 * Jose: «si la foto tiene la referencia del producto, la imagen tome
 * la referencia y busque exactamente»). La vía de texto histórica
 * buscaba el modelo leído con ilike y, si la lectura traía un sufijo
 * de más o de menos («(F0)», la variante sin «/14») o un carácter
 * cambiado, el producto exacto entraba como una coincidencia más y
 * los hermanos de familia lo pasaban por similitud visual (medido:
 * la caja PTZ dejaba su exacto DS-2SE4C425MWG-E/14 tercero y la caja
 * PIR su DS-PDP15P-EG2-WB tercero). Esta resolución compara la
 * referencia leída contra TODOS los SKU activos, con claves
 * normalizadas (sin guiones ni mayúsculas, y también sin el prefijo
 * KIT- con que los kits llevan el modelo raíz):
 * - Igualdad exacta → rango 0. Vale para el modelo leído y para
 *   cualquier fragmento de texto visible que sea, entero, un SKU del
 *   catálogo (la caja suele imprimir la referencia en más de un
 *   sitio y la lectura principal puede quedarse con otra línea).
 * - Distancia de edición dentro de la tolerancia ya existente
 *   (≤1 en códigos cortos, ≤2 en largos) → rango 1 SOLO si el
 *   candidato es inequívoco: único a la distancia mínima, o único
 *   de su marca entre los empatados. Un empate sin desempate no
 *   fija a nadie: fijar por parecido de texto débil está prohibido.
 * Sin coincidencia de referencia, el mapa sale vacío y el
 * comportamiento de la búsqueda no cambia en nada.
 */
async function resolveReferenceMatches(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  read: PhotoRead,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const modelTarget = read.modelText ? normalizeModelKey(read.modelText) : "";
  const exactTargets = new Set<string>();
  if (modelTarget.length >= 6) exactTargets.add(modelTarget);
  for (const fragment of read.visibleText) {
    const key = normalizeModelKey(fragment);
    if (key.length >= 6) exactTargets.add(key);
  }
  if (exactTargets.size === 0) return out;
  const fuzzyActive = modelTarget.length >= 6;
  const maxDistance = modelTarget.length >= 11 ? 2 : 1;
  const brandKey = normalizeBrandKey(read.brand);

  const rows: Array<Record<string, unknown>> = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin
      .from("products")
      .select("id, sku, brands(name)")
      .eq("active", true)
      .range(from, from + pageSize - 1);
    if (error || !data) break;
    const batch = data as Array<Record<string, unknown>>;
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }

  const fuzzy: Array<{ id: string; distance: number; brandMatch: boolean }> =
    [];
  for (const row of rows) {
    const rawKey = normalizeModelKey(String(row.sku ?? ""));
    if (rawKey.length < 4) continue;
    const skuKey = rawKey.startsWith("KIT") ? rawKey.slice(3) : rawKey;
    const id = String(row.id);
    let isExact = false;
    for (const target of exactTargets) {
      if (rawKey === target || skuKey === target) {
        isExact = true;
        break;
      }
    }
    if (isExact) {
      out.set(id, 0);
      continue;
    }
    if (!fuzzyActive) continue;
    if (Math.abs(skuKey.length - modelTarget.length) > maxDistance) continue;
    const distance = Math.min(
      levenshtein(rawKey, modelTarget),
      levenshtein(skuKey, modelTarget),
    );
    if (distance > maxDistance) continue;
    const brandName = (row.brands as { name?: string } | null)?.name ?? null;
    fuzzy.push({
      id,
      distance,
      brandMatch: brandKey != null && normalizeBrandKey(brandName) === brandKey,
    });
  }
  if (fuzzy.length > 0 && out.size === 0) {
    const minDistance = Math.min(...fuzzy.map((entry) => entry.distance));
    const atMin = fuzzy.filter((entry) => entry.distance === minDistance);
    let winner: string | null = null;
    if (atMin.length === 1) {
      winner = atMin[0].id;
    } else {
      const brandWinners = atMin.filter((entry) => entry.brandMatch);
      if (brandWinners.length === 1) winner = brandWinners[0].id;
    }
    if (winner) out.set(winner, 1);
  }
  return out;
}

async function findTextMatches(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  read: PhotoRead,
  meta: Map<string, CandidateMeta>,
): Promise<TextMatch[]> {
  const jobs: Array<{ kind: TextMatch["kind"]; pattern: string | null }> = [
    { kind: "model", pattern: read.modelText ? ilikePattern(read.modelText) : null },
    { kind: "name", pattern: read.productNameText ? ilikePattern(read.productNameText) : null },
    { kind: "series", pattern: read.seriesText ? ilikePattern(read.seriesText) : null },
  ];
  const found = new Map<string, TextMatch>();
  const brandKey = normalizeBrandKey(read.brand);
  const compat = FAMILY_COMPAT[read.family];
  const familyKnown =
    Boolean(compat) && read.familyConfidence >= VISION_MIN_CONFIDENCE;
  // La referencia impresa se resuelve SIEMPRE (no solo cuando el
  // ilike sale vacío): sus productos entran como candidatos de
  // modelo y fijan el primer puesto en la selección final.
  const refMap = await resolveReferenceMatches(admin, read);

  for (const job of jobs) {
    if (!job.pattern && !(job.kind === "model" && refMap.size > 0)) {
      continue;
    }
    let candidateIds = job.pattern
      ? await queryTextCandidates(admin, job.pattern)
      : [];
    if (candidateIds.length === 0 && job.kind === "model" && job.pattern) {
      candidateIds = await fuzzyModelCandidates(admin, read);
    }
    if (job.kind === "model") {
      for (const id of refMap.keys()) {
        if (!candidateIds.includes(id)) candidateIds.push(id);
      }
    }
    if (candidateIds.length === 0) continue;
    const missing = candidateIds.filter((id) => !meta.has(id));
    if (missing.length > 0) {
      const extra = await hydrateCandidateMeta(admin, missing);
      for (const [id, value] of extra) meta.set(id, value);
    }
    const candidates = candidateIds
      .map((id) => meta.get(id))
      .filter((c): c is CandidateMeta => Boolean(c && c.active));
    let kept: CandidateMeta[] = [];
    if (job.kind === "model") {
      kept = [...candidates].sort((a, b) => {
        // La referencia exacta manda también aquí: no puede caer
        // fuera del cupo de coincidencias de modelo.
        const aRef = refMap.get(a.id) ?? 2;
        const bRef = refMap.get(b.id) ?? 2;
        if (aRef !== bRef) return aRef - bRef;
        const aBrand = brandKey && a.brandKey === brandKey ? 0 : 1;
        const bBrand = brandKey && b.brandKey === brandKey ? 0 : 1;
        return aBrand - bBrand;
      });
    } else if (familyKnown) {
      // Con familia identificada, la familia es la PUERTA y la marca
      // solo ordena: relajar a «solo marca» colaba grabadores en la
      // búsqueda de una caja de cámara (medido: «TURBO HD» traía DVR
      // como coincidencia de nombre). La serie, que es una línea
      // amplia, exige además la marca.
      const passes: Array<(c: CandidateMeta) => boolean> =
        job.kind === "series"
          ? [
              (c) =>
                (!brandKey || c.brandKey === brandKey) &&
                (compat as CatalogFamily[]).includes(c.family),
            ]
          : [
              (c) =>
                (!brandKey || c.brandKey === brandKey) &&
                (compat as CatalogFamily[]).includes(c.family),
              (c) => (compat as CatalogFamily[]).includes(c.family),
            ];
      for (const pass of passes) {
        kept = candidates.filter(pass);
        if (kept.length > 0) break;
      }
    } else {
      const passes: Array<(c: CandidateMeta) => boolean> = [
        (c) => !brandKey || c.brandKey === brandKey,
        () => true,
      ];
      // Sin familia identificada, la serie exige la marca leída.
      const applicable = job.kind === "series" ? passes.slice(0, 1) : passes;
      for (const pass of applicable) {
        kept = candidates.filter(pass);
        if (kept.length > 0) break;
      }
    }
    const cap = job.kind === "model" ? 5 : 8;
    const modelKey = read.modelText ? normalizeModelKey(read.modelText) : "";
    for (const candidate of kept.slice(0, cap)) {
      if (!found.has(candidate.id)) {
        const refRank =
          job.kind === "model" ? (refMap.get(candidate.id) ?? 2) : 2;
        found.set(candidate.id, {
          id: candidate.id,
          kind: job.kind,
          exactSku:
            refRank === 0 ||
            (job.kind === "model" &&
              modelKey.length >= 4 &&
              normalizeModelKey(candidate.sku) === modelKey),
          familyMatch:
            familyKnown &&
            (compat as CatalogFamily[]).includes(candidate.family),
          refRank,
        });
      }
    }
  }
  const kindOrder = { model: 0, name: 1, series: 2 } as const;
  return [...found.values()]
    .sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind])
    .slice(0, 12);
}

/* ------------------------------------------------------------------ */
/* Similitud real de un producto de la vía de texto                    */
/* ------------------------------------------------------------------ */

function parseStoredEmbedding(raw: unknown): number[] | null {
  if (Array.isArray(raw)) {
    const nums = raw.map(Number);
    return nums.every(Number.isFinite) ? nums : null;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const nums = parsed.map(Number);
        return nums.every(Number.isFinite) ? nums : null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Similitud REAL de los productos hallados por texto: coseno entre los
 * embeddings de las vistas de la consulta y el embedding guardado del
 * producto (el mismo índice de la vía visual). Sin fila en el índice,
 * null: la tarjeta se muestra sin porcentaje antes que con uno
 * inventado.
 */
async function textMatchSimilarities(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  ids: string[],
  viewEmbeddings: number[][],
): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  if (ids.length === 0 || viewEmbeddings.length === 0) return out;
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error } = await admin
      .from("product_image_embeddings")
      .select("product_id, embedding")
      .in("product_id", chunk);
    if (error) {
      console.error("[image-search] embeddings exactos fallaron:", error.message);
      continue;
    }
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const stored = parseStoredEmbedding(row.embedding);
      if (!stored) continue;
      let best = 0;
      for (const view of viewEmbeddings) {
        best = Math.max(best, cosine(view, stored));
      }
      out.set(String(row.product_id), best);
    }
  }
  return out;
}

/**
 * Metadatos de TODOS los productos activos de una marca (o de todo el
 * catálogo si brandId es null), paginados. Sostiene la re-puntuación
 * exacta por familia: hay que poder enumerar los productos de la
 * familia identificada aunque el RPC no los haya devuelto.
 */
async function fetchCatalogMeta(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  brandId: string | null,
): Promise<Map<string, CandidateMeta>> {
  const rows: Array<Record<string, unknown>> = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    let query = admin
      .from("products")
      .select("id, sku, name, name_en, brand_id, brand_type_id, active")
      .eq("active", true)
      .range(from, from + pageSize - 1);
    if (brandId) query = query.eq("brand_id", brandId);
    const { data, error } = await query;
    if (error) {
      console.error("[image-search] censo de catálogo falló:", error.message);
      break;
    }
    const batch = (data ?? []) as Array<Record<string, unknown>>;
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  if (rows.length === 0) return new Map();
  const brandIds = [...new Set(rows.map((r) => String(r.brand_id ?? "")).filter(Boolean))];
  const typeIds = [...new Set(rows.map((r) => String(r.brand_type_id ?? "")).filter(Boolean))];
  const brandNameById = new Map<string, string>();
  for (let i = 0; i < brandIds.length; i += 150) {
    const { data } = await admin.from("brands").select("id, name").in("id", brandIds.slice(i, i + 150));
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      brandNameById.set(String(row.id), String(row.name ?? ""));
    }
  }
  const typeSlugById = new Map<string, string>();
  for (let i = 0; i < typeIds.length; i += 150) {
    const { data } = await admin.from("brand_types").select("id, slug").in("id", typeIds.slice(i, i + 150));
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      typeSlugById.set(String(row.id), String(row.slug ?? ""));
    }
  }
  const meta = new Map<string, CandidateMeta>();
  for (const row of rows) {
    const id = String(row.id);
    const brandName = brandNameById.get(String(row.brand_id ?? "")) ?? null;
    const typeSlug = typeSlugById.get(String(row.brand_type_id ?? "")) ?? null;
    meta.set(id, {
      id,
      sku: String(row.sku ?? ""),
      name: String(row.name ?? ""),
      combinedName: `${String(row.name ?? "")} ${String(row.name_en ?? "")}`,
      active: true,
      brandName,
      brandKey: normalizeBrandKey(brandName),
      typeSlug,
      family: catalogFamilyOf(typeSlug, `${String(row.name ?? "")} ${String(row.name_en ?? "")}`),
    });
  }
  return meta;
}

async function findBrandId(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  brandKey: string | null,
): Promise<string | null> {
  if (!brandKey) return null;
  const { data, error } = await admin.from("brands").select("id, name");
  if (error) return null;
  for (const row of (data ?? []) as Array<Record<string, unknown>>) {
    if (normalizeBrandKey(String(row.name ?? "")) === brandKey) {
      return String(row.id);
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Concordancia de atributos impresos                                  */
/* ------------------------------------------------------------------ */

/**
 * Quinta corrección (2026-12-06, endurecimiento final): la lectura de
 * visión captura los ATRIBUTOS distintivos impresos en la caja
 * («Two-way Audio», «3K», «OwlView», «Wise-ISP») en visibleText y en
 * el nombre/serie leídos, pero ninguna vía los usaba para ordenar
 * DENTRO de la familia: la caja TurboHD 3K con audio bidireccional de
 * Jose devolvía primero dos turret ColorVu genéricas (entraban por la
 * serie «TURBO HD», una línea con cientos de productos) y el producto
 * de la caja — el único turret 3K con audio bidireccional — quedaba
 * el 15.º por coseno puro. La concordancia de atributos puntúa cada
 * candidato por cuántas frases distintivas leídas aparecen en su
 * nombre oficial (ES+EN); una frase solo pesa si es DISCRIMINANTE
 * dentro de la familia (aparece en ≤15% de los candidatos: «turret»
 * o «turbo» a secas no discriminan y pesan 0). Es un mecanismo
 * general de ranking, no una regla por producto: vale para
 * cualquier atributo impreso legible en cualquier familia.
 */
function normalizeAttrText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ATTR_FILLER_TOKENS = new Set([
  "the", "a", "an", "de", "la", "el", "los", "las", "con", "para",
  "por", "una", "uno", "and", "with", "for", "of", "en", "y", "o",
]);

/**
 * Vocabulario de FORMA de cada familia fotografiada: las frases que
 * solo repiten qué ES el producto (un «speed dome» dentro de la
 * familia PTZ) no son atributos del modelo, aunque estadísticamente
 * sean raras en los nombres (la mayoría de las PTZ se nombran «PTZ
 * Camera» y solo unas pocas «Speed Dome»: la frase «ir speed dome»
 * coronó a esas pocas sobre la caja fotografiada, cuyo producto no
 * lleva la frase en el nombre). Una frase candidata se descarta si
 * contiene una forma de la familia, está contenida en ella o es uno
 * de sus tokens.
 */
const FAMILY_FORM_PHRASES: Partial<Record<PhotoFamily, string[]>> = {
  turret_camera: ["turret camera", "turret", "eyeball camera", "eyeball"],
  bullet_camera: ["bullet camera", "bullet"],
  dome_camera: ["dome camera", "dome", "minidome", "mini dome"],
  ptz_camera: ["speed dome", "ptz camera", "ptz", "dome camera"],
  fisheye_camera: ["fisheye camera", "fisheye", "panoramic camera"],
  box_camera: ["box camera"],
  camera_kit: ["camera kit", "surveillance kit", "security kit", "kit"],
  door_station: ["door station", "video doorbell", "doorbell", "video intercom"],
  indoor_monitor: ["indoor monitor", "indoor station", "monitor"],
  motion_detector: ["motion detector", "pir detector", "motion sensor"],
  door_contact: ["door contact", "magnetic contact", "opening detector"],
  glass_break: ["glass break detector", "glass break", "glassbreak"],
  smoke_detector: ["smoke detector", "smoke alarm"],
  flood_detector: ["flood detector", "leak detector", "water leak"],
  keypad: ["keypad"],
  remote_control: ["remote control", "remote", "keyfob"],
  alarm_hub: ["hub", "control panel"],
  siren: ["siren"],
  recorder: ["nvr", "dvr", "video recorder", "recorder"],
  gate_operator: ["gate operator", "gate motor", "operator"],
  barrier: ["barrier", "boom barrier"],
  camera_mount: ["wall mount", "mount", "bracket"],
  network_device: ["poe switch", "switch", "network"],
  access_control: ["access control"],
};

function isFamilyFormPhrase(phrase: string, family: PhotoFamily): boolean {
  const forms = FAMILY_FORM_PHRASES[family];
  if (!forms) return false;
  for (const form of forms) {
    if (phrase === form) return true;
    if (phrase.includes(form) || form.includes(phrase)) return true;
    if (!phrase.includes(" ") && form.split(" ").includes(phrase)) {
      return true;
    }
  }
  return false;
}

function attributePhrasesOf(read: PhotoRead): string[] {
  const brandNorm = normalizeAttrText(read.brand ?? "");
  const modelNorm = normalizeAttrText(read.modelText ?? "");
  const fragments = [
    ...read.visibleText,
    read.productNameText ?? "",
    read.seriesText ?? "",
  ];
  const phrases = new Set<string>();
  for (const fragment of fragments) {
    const norm = normalizeAttrText(fragment);
    if (!norm) continue;
    const tokens = norm.split(" ").filter(Boolean);
    if (tokens.length >= 2) {
      phrases.add(norm);
    } else if (tokens.length === 1) {
      const token = tokens[0];
      if (token.length >= 5 || /\d/.test(token)) phrases.add(token);
    }
    // Los tokens sueltos solo se extraen de fragmentos CORTOS
    // (≤3 palabras: distintivos e inscripciones de la caja). Un
    // fragmento largo es prosa o un eslogan («First Choice for
    // Security Professionals») y sus palabras sueltas («security»)
    // no son atributos del producto: medido en la caja PTZ, ese
    // token bastó para coronar un speed dome equivocado.
    if (tokens.length > 3) continue;
    for (const token of tokens) {
      if (ATTR_FILLER_TOKENS.has(token)) continue;
      if (token.length >= 5 || (token.length >= 2 && /\d/.test(token))) {
        phrases.add(token);
      }
    }
  }
  // Marca y modelo tienen sus propias vías (identidad); no son
  // atributos de ranking. Y el vocabulario de forma de la propia
  // familia tampoco: describe la familia, no el modelo.
  for (const phrase of [...phrases]) {
    if (phrase === brandNorm || (modelNorm && phrase === modelNorm)) {
      phrases.delete(phrase);
    } else if (isFamilyFormPhrase(phrase, read.family)) {
      phrases.delete(phrase);
    }
  }
  return [...phrases].slice(0, 24);
}

function buildAttributeScorer(
  read: PhotoRead,
  pool: CandidateMeta[],
): (candidate: CandidateMeta) => number {
  const phrases = attributePhrasesOf(read);
  if (phrases.length === 0 || pool.length === 0) return () => 0;
  const normalizedPool = pool.map(
    (candidate) => ` ${normalizeAttrText(candidate.combinedName)} `,
  );
  // Una frase solo discrimina si es RARA en la familia (≤15%):
  // «turbo hd» o «fixed» aparecen en decenas de turret y coronaban
  // a los genéricos con la misma puntuación que el atributo real
  // («two way audio», en 2-3 productos). Medido 2026-12-06.
  const maxDf = Math.max(2, Math.floor(pool.length * 0.15));
  const kept: string[] = [];
  for (const phrase of phrases) {
    const needle = ` ${phrase} `;
    let df = 0;
    for (const name of normalizedPool) {
      if (name.includes(needle)) df += 1;
    }
    if (df > 0 && df <= maxDf) kept.push(phrase);
  }
  if (kept.length === 0) return () => 0;
  const cache = new Map<string, number>();
  return (candidate: CandidateMeta) => {
    if (!candidate || typeof candidate.combinedName !== "string") return 0;
    const cached = cache.get(candidate.id);
    if (cached != null) return cached;
    const name = ` ${normalizeAttrText(candidate.combinedName)} `;
    let score = 0;
    for (const phrase of kept) {
      if (name.includes(` ${phrase} `)) score += 1;
    }
    cache.set(candidate.id, score);
    return score;
  };
}

/* ------------------------------------------------------------------ */
/* Fusión visual (vía histórica)                                       */
/* ------------------------------------------------------------------ */

type FusionOutcome = {
  /** Mapa fusionado por máximo entre vistas (solo filas ≥ RPC_FLOOR). */
  fused: Map<string, number>;
  fullTop: number;
  strong: boolean;
  viewEmbeddings: number[][];
};

async function runVisualFusion(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  input: {
    base64: string;
    mimeType: string;
    variants?: Array<{ base64: string; mimeType: string }>;
  },
): Promise<FusionOutcome> {
  let rpcAttempts = 0;
  let rpcFailures = 0;
  const matchRowsSafe = async (
    embedding: number[],
  ): Promise<MatchRow[] | null> => {
    rpcAttempts += 1;
    try {
      return await matchRows(admin, embedding);
    } catch (error) {
      if (error instanceof ImageSearchNotConfiguredError) {
        rpcFailures += 1;
        return null;
      }
      throw error;
    }
  };

  const viewEmbeddings: number[][] = [];
  const fullEmbedding = await embedImage({
    base64: input.base64,
    mimeType: input.mimeType,
  });
  if (fullEmbedding) viewEmbeddings.push(fullEmbedding);
  const fullRows = fullEmbedding ? await matchRowsSafe(fullEmbedding) : null;
  const fullTop = (fullRows ?? []).reduce(
    (max, row) => Math.max(max, Number(row.similarity)),
    0,
  );

  const fused = new Map<string, number>();
  const absorb = (list: MatchRow[]) => {
    for (const row of list) {
      const id = String(row.product_id);
      const sim = Number(row.similarity);
      if (sim > (fused.get(id) ?? 0)) fused.set(id, sim);
    }
  };

  if (fullRows && fullTop >= STRONG_TRIGGER_SIMILARITY) {
    absorb(fullRows);
    return { fused, fullTop, strong: true, viewEmbeddings };
  }

  let anyEmbedding = Boolean(fullEmbedding);
  if (fullRows) absorb(fullRows);
  const serverViews = await buildWeakViews({
    base64: input.base64,
    mimeType: input.mimeType,
  });
  const viewInputs: Array<{ base64: string; mimeType: string }> = [
    ...serverViews.map((view) => ({
      base64: view.base64 ?? "",
      mimeType: view.mimeType ?? "image/jpeg",
    })),
    ...(input.variants ?? []).slice(0, 2),
  ].filter((view) => view.base64.length > 0);
  if (viewInputs.length > 0) {
    const embeddings = await Promise.all(
      viewInputs.map((view) =>
        embedImage({ base64: view.base64, mimeType: view.mimeType }),
      ),
    );
    const rowsList = await Promise.all(
      embeddings.map((embedding) =>
        embedding ? matchRowsSafe(embedding) : Promise.resolve(null),
      ),
    );
    embeddings.forEach((embedding, i) => {
      if (!embedding) return;
      anyEmbedding = true;
      viewEmbeddings.push(embedding);
      const rows = rowsList[i];
      if (rows) absorb(rows);
    });
  }
  if (!anyEmbedding) throw new ImageSearchProviderError();
  if (rpcAttempts > 0 && rpcFailures === rpcAttempts) {
    throw new ImageSearchNotConfiguredError();
  }
  return { fused, fullTop, strong: false, viewEmbeddings };
}

/* ------------------------------------------------------------------ */
/* Selección final: texto + filtro de familia + pisos                  */
/* ------------------------------------------------------------------ */

type SelectedRow = { product_id: string; similarity: number | null };

async function selectDisplayRows(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  fusion: FusionOutcome,
  read: PhotoRead | null,
): Promise<SelectedRow[]> {
  const baseFloor = fusion.strong ? minSimilarity() : weakMinSimilarity();
  const visualSorted = [...fusion.fused.entries()]
    .map(([product_id, similarity]) => ({ product_id, similarity }))
    .sort((a, b) => b.similarity - a.similarity);
  const unfiltered = visualSorted
    .filter((row) => row.similarity >= baseFloor)
    .slice(0, WEAK_MAX_RESULTS);

  if (!read || !read.isProductPhoto) {
    return unfiltered;
  }

  const meta = await hydrateCandidateMeta(
    admin,
    visualSorted.map((row) => row.product_id),
  );
  const textMatches = await findTextMatches(admin, read, meta);
  const textSimilarities = await textMatchSimilarities(
    admin,
    textMatches.map((match) => match.id),
    fusion.viewEmbeddings,
  );
  const compat = FAMILY_COMPAT[read.family];
  const filterActive =
    Boolean(compat) && read.familyConfidence >= VISION_MIN_CONFIDENCE;
  const compatSetEarly = filterActive
    ? new Set(compat as CatalogFamily[])
    : null;
  const attrScorerEarly = buildAttributeScorer(
    read,
    [...meta.values()].filter(
      (candidate) =>
        candidate.active &&
        (!compatSetEarly || compatSetEarly.has(candidate.family)),
    ),
  );
  const kindOrder = { model: 0, name: 1, series: 2 } as const;
  const textRows: SelectedRow[] = textMatches
    .map((match) => ({
      product_id: match.id,
      similarity:
        textSimilarities.get(match.id) ??
        (fusion.fused.has(match.id) ? fusion.fused.get(match.id)! : null),
      kind: match.kind,
      exactSku: match.exactSku,
      familyMatch: match.familyMatch,
      refRank: match.refRank,
      attrScore: attrScorerEarly(meta.get(match.id) ?? ({} as CandidateMeta)),
    }))
    .sort((a, b) => {
      // La REFERENCIA impresa manda sobre todo lo demás: si la foto
      // trae el modelo y ese producto está en el catálogo, va
      // primero (sexta corrección).
      if (a.refRank !== b.refRank) return a.refRank - b.refRank;
      // La familia fotografiada manda también ENTRE clases de
      // coincidencia: el texto leído suele nombrar la raíz del
      // componente (la cámara) cuando lo fotografiado es el conjunto
      // (su kit), y un nombre dentro de la familia vale más que un
      // modelo fuera de ella (medido en el pantallazo del kit IPC-D:
      // la cámara entraba por modelo y el kit por nombre, y la cámara
      // quedaba por encima del producto fotografiado).
      if (a.familyMatch !== b.familyMatch) return a.familyMatch ? -1 : 1;
      // La identidad por modelo manda sobre la concordancia de
      // atributos; entre las demás clases, un candidato cuyo nombre
      // concuerda con los atributos impresos leídos (el turret 3K
      // con audio bidireccional) vale más que una coincidencia de
      // serie amplia sin un solo atributo («TURBO HD»).
      const aModel = a.kind === "model" ? 0 : 1;
      const bModel = b.kind === "model" ? 0 : 1;
      if (aModel !== bModel) return aModel - bModel;
      if (a.attrScore !== b.attrScore) return b.attrScore - a.attrScore;
      if (kindOrder[a.kind] !== kindOrder[b.kind]) {
        return kindOrder[a.kind] - kindOrder[b.kind];
      }
      if (a.exactSku !== b.exactSku) return a.exactSku ? -1 : 1;
      return (b.similarity ?? -1) - (a.similarity ?? -1);
    })
    .map(({ product_id, similarity }) => ({ product_id, similarity }));
  const textIds = new Set(textRows.map((row) => row.product_id));

  if (!filterActive) {
    const rest = unfiltered.filter((row) => !textIds.has(row.product_id));
    return [...textRows, ...rest].slice(0, WEAK_MAX_RESULTS);
  }

  const compatSet = new Set(compat as CatalogFamily[]);
  const brandKey = normalizeBrandKey(read.brand);

  // RE-PUNTUACIÓN EXACTA DE LA FAMILIA (medido el 2026-12-06): el RPC
  // match_product_images es una búsqueda aproximada y PIERDE vecinos
  // verdaderos enteros por familia: con la turret Uniview instalada de
  // Jose no devolvió NI UNA turret en ninguna vista, mientras el
  // coseno exacto de las turret Uniview contra esas mismas vistas es
  // 0.74–0.78 (y el del par OCB que sí devolvió coincide al cuarto
  // decimal con su coseno exacto: lo que devuelve es exacto, lo que
  // omite es el problema). Con la familia identificada por la lectura,
  // se puntúa la familia ENTERA con coseno exacto contra las vistas
  // (primero la marca leída; si no basta, todo el catálogo) y se
  // fusiona con lo que el RPC haya traído.
  const familyScores = new Map<string, number>();
  const noteScore = (id: string, score: number) => {
    if (score > (familyScores.get(id) ?? 0)) familyScores.set(id, score);
  };
  for (const row of visualSorted) {
    const candidate = meta.get(row.product_id);
    if (candidate?.active && compatSet.has(candidate.family)) {
      noteScore(row.product_id, row.similarity);
    }
  }
  const exactlyScored = new Set<string>();
  const rescore = async (census: Map<string, CandidateMeta>) => {
    for (const [id, candidate] of census) {
      if (!meta.has(id)) meta.set(id, candidate);
    }
    const pending = [...census.values()]
      .filter(
        (candidate) =>
          compatSet.has(candidate.family) && !exactlyScored.has(candidate.id),
      )
      .map((candidate) => candidate.id);
    if (pending.length === 0) return;
    const exact = await textMatchSimilarities(admin, pending, fusion.viewEmbeddings);
    for (const id of pending) {
      exactlyScored.add(id);
      const value = exact.get(id);
      if (value != null) noteScore(id, value);
    }
  };
  const strongFamilyCount = () =>
    [...familyScores.values()].filter((s) => s >= RELAXED_FAMILY_FLOOR).length;
  const brandId = await findBrandId(admin, brandKey);
  if (brandId) {
    await rescore(await fetchCatalogMeta(admin, brandId));
  }
  // Sin marca leída (el producto en la mano, sin logotipo visible),
  // la familia no puede depender del RPC aproximado ni de un censo
  // de marca que no existe: se puntúa el catálogo completo. Con
  // marca, el censo completo sigue siendo el respaldo cuando la
  // familia de esa marca no basta.
  if (strongFamilyCount() < 3 || !brandId) {
    await rescore(await fetchCatalogMeta(admin, null));
  }

  const attrScorer = buildAttributeScorer(
    read,
    [...meta.values()].filter(
      (candidate) => candidate.active && compatSet.has(candidate.family),
    ),
  );
  const inFamily = [...familyScores.entries()]
    .map(([product_id, similarity]) => ({ product_id, similarity }))
    .sort((a, b) => b.similarity - a.similarity);
  const tierA = inFamily.filter(
    (row) => row.similarity >= baseFloor && !textIds.has(row.product_id),
  );
  const tierB = inFamily.filter(
    (row) =>
      row.similarity >= RELAXED_FAMILY_FLOOR &&
      row.similarity < baseFloor &&
      !textIds.has(row.product_id),
  );

  // POOL ÚNICO ORDENADO (quinta corrección): texto y familia ya no
  // son bloques que se anteponen — se ordenan juntos por evidencia:
  // (0) identidad por modelo impreso dentro de la familia (o SKU
  // exacto, que no lo veta la taxonomía); (1) la familia identificada
  // — coincidencias de nombre/serie y candidatos visuales de la
  // familia — ordenada por marca leída, concordancia de atributos
  // impresos y parecido; (2) coincidencias de texto fuera de la
  // familia. Con bloques, la coincidencia de nombre «TURBO HD» (una
  // plataforma, no un producto) quedaba fijada sobre el turret 3K
  // con audio bidireccional de la caja aunque su concordancia de
  // atributos fuera mayor y su parecido también.
  type PoolRow = {
    product_id: string;
    similarity: number | null;
    /** Rango de referencia impresa: 0/1 fijan el primer puesto. */
    ref: number;
    group: number;
    attr: number;
    brandRank: number;
    src: string;
  };
  const brandRankOf = (id: string) =>
    brandKey && meta.get(id)?.brandKey === brandKey ? 0 : 1;
  // En MODO FUERTE la foto ES prácticamente la foto del catálogo
  // (parecido ≥0.90): manda el parecido puro y la concordancia de
  // atributos NO puede degradar la coincidencia casi idéntica — el
  // switch fotografiado (0.9555 contra su propio producto) quedaba
  // cuarto porque otros switches con «gigabit» en el nombre sumaban
  // un atributo que el suyo no trae escrito. La concordancia es una
  // herramienta del modo débil, donde el parecido no discrimina.
  const attrOf = (candidate: CandidateMeta | undefined) =>
    fusion.strong || !candidate ? 0 : attrScorer(candidate);
  const poolRows: PoolRow[] = [];
  for (const match of textMatches) {
    poolRows.push({
      product_id: match.id,
      similarity:
        textSimilarities.get(match.id) ??
        (fusion.fused.has(match.id) ? fusion.fused.get(match.id)! : null),
      ref: match.refRank,
      group:
        match.kind === "model" && (match.familyMatch || match.exactSku)
          ? 0
          : match.familyMatch
            ? 1
            : 2,
      attr: attrOf(meta.get(match.id)),
      brandRank: brandRankOf(match.id),
      src: "text",
    });
  }
  for (const [rows, src] of [
    [tierA, "tierA"],
    [tierB, "tierB"],
  ] as const) {
    for (const row of rows) {
      poolRows.push({
        product_id: row.product_id,
        similarity: row.similarity,
        ref: 2,
        group: 1,
        attr: attrOf(meta.get(row.product_id)),
        brandRank: brandRankOf(row.product_id),
        src,
      });
    }
  }
  poolRows.sort(
    (a, b) =>
      // La REFERENCIA impresa es la primera llave del pool entero:
      // el producto cuya referencia trae la foto va primero aunque
      // un hermano de familia puntúe más alto en lo visual (sexta
      // corrección). Debajo de la referencia, el orden de siempre:
      // grupo de evidencia, marca leída, atributos y parecido; la
      // disciplina de familia del resto de la lista no se toca.
      a.ref - b.ref ||
      a.group - b.group ||
      a.brandRank - b.brandRank ||
      b.attr - a.attr ||
      (b.similarity ?? -1) - (a.similarity ?? -1),
  );
  if (poolRows.length > 0) {
    const top = poolRows.slice(0, WEAK_MAX_RESULTS);
    return top.map(({ product_id, similarity }) => ({
      product_id,
      similarity,
    }));
  }
  // Familia identificada sin UN solo candidato en el índice: con
  // lectura segura es vacío honesto (jamás un intruso de otra
  // familia); con lectura insegura se conserva el comportamiento
  // anterior para no romper casos que hoy pasan.
  if (read.familyConfidence >= VISION_HONEST_EMPTY_CONFIDENCE) {
    return [];
  }
  return unfiltered;
}

/* ------------------------------------------------------------------ */
/* Búsqueda pública                                                    */
/* ------------------------------------------------------------------ */

export async function searchProductsByImage(
  req: Request,
  input: {
    base64: string;
    mimeType: string;
    /** Recortes centrales de la misma foto (80% y 65%) que puede
     * mandar el navegador; en el modo débil se fusionan como vistas
     * extra, pero las vistas principales las genera el servidor. */
    variants?: Array<{ base64: string; mimeType: string }>;
  },
  locale: Locale,
): Promise<ImageSearchResult> {
  const ip = getClientIp(req);
  if (!checkRateLimit(`image-search-ip:${ip}`, 12, 10 * 60 * 1000)) {
    throw new ImageSearchRateLimitError();
  }
  if (!isImageEmbedConfigured()) {
    throw new ImageSearchNotConfiguredError();
  }

  const admin = createSupabaseAdminClient();

  // La lectura por visión corre EN PARALELO con la fusión visual: si
  // falla, devuelve null y la búsqueda sigue solo con embeddings.
  const visionPromise = readPhotoMerged(input).catch(() => null);
  const fusion = await runVisualFusion(admin, input);
  const read = await visionPromise;

  const rows = await selectDisplayRows(admin, fusion, read);

  if (rows.length === 0) {
    return { results: [], total: 0, distinguishingQuestion: null };
  }

  const ids = rows.map((row) => String(row.product_id));
  const similarityById = new Map(
    rows.map((row) => [String(row.product_id), row.similarity]),
  );
  const products = await getStorefrontProductsInOrder(ids);
  const productById = new Map(products.map((p) => [p.id, p]));

  const results: ImageSearchResultCard[] = [];
  for (const id of ids) {
    const product = productById.get(id);
    if (!product) continue;
    results.push({
      id: product.id,
      name: storefrontProductDisplayName(product, locale),
      sku: product.sku,
      brand: storefrontLocalizedText(
        locale,
        product.brand_name,
        product.brand_name_en,
      ),
      price: product.price_client,
      url: `/products/${product.slug}`,
      imageUrl: storefrontPrimaryImageUrl(product),
      similarity: similarityById.get(id) ?? null,
      highlights: buildHighlights(product, locale),
    });
  }

  const topForQuestion = results.slice(0, 4).map((card) => ({
    product: productById.get(card.id)!,
    similarity: card.similarity ?? 0,
  }));

  return {
    results,
    total: results.length,
    distinguishingQuestion: buildDistinguishingQuestion(topForQuestion, locale),
  };
}
