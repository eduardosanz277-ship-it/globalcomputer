import type { Locale } from "@/components/i18n/translations";
import { assertRemoteOk } from "@/lib/errors/rsc-network-error";
import { attachJudgemeSummaries } from "@/lib/judgeme/judgeme.server";
import {
  resolveStorefrontUnitPrice,
  type StorefrontPriceTier,
} from "@/lib/storefront-pricing";
import { toPublicCatalogPageData } from "@/lib/storefront-public";
import { getCatalogSupabase, withCatalogCache } from "@/lib/supabaseCatalogClient";
import { storefrontLocalizedText } from "@/modules/catalog/storefront-product.shared";
import {
  parseStorefrontCatalogPrice,
  parseStorefrontCatalogQuery,
  type StorefrontCatalogFacets,
  type StorefrontCatalogPageData,
  type StorefrontCatalogSort,
} from "@/modules/catalog/storefront-catalog.shared";
import {
  CAME_AUTOMATION_EQUIPMENT_SKUS,
  CAME_LINE_SPARE_SKUS,
} from "@/lib/came-automation-equipment";
import { listActiveCharacteristicGenerals } from "@/modules/catalog/storefront-security.service";
import type { StorefrontProduct } from "@/modules/catalog/storefront-product.shared";
import {
  mapStorefrontProductRow,
  STOREFRONT_PRODUCT_SELECT,
} from "@/modules/catalog/storefront-products.service";

/** Conjunto de productos de cada listado (antes, una consulta `listProductsBy…` por página). */
export type StorefrontCatalogScope =
  | { kind: "all" }
  | { kind: "featured" }
  | { kind: "offers" }
  | { kind: "brand"; brandId: string; brandSlug?: string }
  | { kind: "brand_type"; brandId: string; brandTypeId: string }
  | { kind: "category"; categoryId: string }
  | { kind: "subcategory"; subcategoryId: string }
  | { kind: "general"; generalId: string }
  | { kind: "specific"; specificId: string };

type ScopeArgs = { p_scope: string; p_scope_id: string | null; p_scope_id2: string | null };

function scopeArgs(scope: StorefrontCatalogScope): ScopeArgs {
  switch (scope.kind) {
    case "brand":
      return { p_scope: "brand", p_scope_id: scope.brandId, p_scope_id2: null };
    case "brand_type":
      return { p_scope: "brand_type", p_scope_id: scope.brandId, p_scope_id2: scope.brandTypeId };
    case "category":
      return { p_scope: "category", p_scope_id: scope.categoryId, p_scope_id2: null };
    case "subcategory":
      return { p_scope: "subcategory", p_scope_id: scope.subcategoryId, p_scope_id2: null };
    case "general":
      return { p_scope: "general", p_scope_id: scope.generalId, p_scope_id2: null };
    case "specific":
      return { p_scope: "specific", p_scope_id: scope.specificId, p_scope_id2: null };
    default:
      return { p_scope: scope.kind, p_scope_id: null, p_scope_id2: null };
  }
}

function toNumberOrNull(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

type FacetsRow = {
  total?: unknown;
  brands?: StorefrontCatalogFacets["brands"];
  categories?: StorefrontCatalogFacets["categories"];
  specifics?: StorefrontCatalogFacets["specifics"];
  price_client?: { min?: unknown; max?: unknown };
  price_business?: { min?: unknown; max?: unknown };
};

const getCatalogFacets = withCatalogCache(
  "storefront-catalog-facets",
  async (args: ScopeArgs): Promise<StorefrontCatalogFacets> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase.rpc("storefront_catalog_facets", args);
    if (error) assertRemoteOk(error);
    const row = (data ?? {}) as FacetsRow;
    return {
      total: Number(row.total ?? 0),
      brands: (row.brands ?? []).map((b) => ({
        id: String(b.id),
        name: String(b.name),
        name_en: b.name_en ?? null,
      })),
      categories: (row.categories ?? []).map((c) => ({
        id: String(c.id),
        name: c.name ?? null,
        name_en: c.name_en ?? null,
      })),
      specifics: (row.specifics ?? []).map((s) => ({
        id: String(s.id),
        name: String(s.name),
        name_en: s.name_en ?? null,
        general_id: String(s.general_id),
        general_name: String(s.general_name),
        general_name_en: s.general_name_en ?? null,
      })),
      priceClient: {
        min: toNumberOrNull(row.price_client?.min),
        max: toNumberOrNull(row.price_client?.max),
      },
      priceBusiness: {
        min: toNumberOrNull(row.price_business?.min),
        max: toNumberOrNull(row.price_business?.max),
      },
    };
  },
);

/**
 * ¿Hay al menos un producto en oferta? (ámbito «offers» del RPC:
 * descuento de cliente o de compañía aplicable). Lo usa el pie para
 * NO enlazar «Ofertas» mientras la sección esté vacía (regla de
 * Jose: el menú solo muestra secciones con productos; auditoría
 * 2026-12-13, con 0 productos en /products/offers el enlace del pie
 * llevaba a una sección muerta).
 */
export async function hasStorefrontOffers(): Promise<boolean> {
  const facets = await getCatalogFacets({
    p_scope: "offers",
    p_scope_id: null,
    p_scope_id2: null,
  });
  return facets.total > 0;
}

/**
 * Generales que el catálogo principal (/products) ofrece como filtro, por
 * slug: los que aportan sin duplicar la taxonomía de tipos. «Estilo de
 * Cámara» y «Tipo de Producto» quedan fuera a propósito (ya los cubren las
 * categorías y los tipos de marca). Las facetas del RPC ya solo traen
 * valores con al menos un producto del ámbito, así que aquí solo se acota
 * qué generales se muestran.
 */
const MAIN_CATALOG_FILTER_GENERAL_SLUGS = [
  "capacidad-de-grabadora",
  "resolucion",
  "tecnologia",
] as const;

const getMainCatalogFilterGeneralIds = withCatalogCache(
  "storefront-main-catalog-filter-generals",
  async (): Promise<string[]> => {
    const generals = await listActiveCharacteristicGenerals();
    const wanted = new Set<string>(MAIN_CATALOG_FILTER_GENERAL_SLUGS);
    return generals.filter((g) => wanted.has(g.slug)).map((g) => g.id);
  },
);

type PageArgs = ScopeArgs & {
  p_tier: StorefrontPriceTier;
  p_locale: Locale;
  p_query: string | null;
  p_brand_ids: string[] | null;
  p_category_ids: string[] | null;
  p_specific_ids: string[] | null;
  p_price_min: number | null;
  p_price_max: number | null;
  p_stock: string[] | null;
  p_discount_only: boolean;
  p_sort: string;
  p_page: number;
  p_page_size: number;
};

type PageResult = {
  products: StorefrontProduct[];
  filteredCount: number;
  pageIndex: number;
};

/** Productos de vitrina por ids conservando el orden recibido. */
export async function getStorefrontProductsInOrder(
  ids: string[],
): Promise<StorefrontProduct[]> {
  if (ids.length === 0) return [];
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select(STOREFRONT_PRODUCT_SELECT)
    .in("id", ids)
    .eq("active", true);
  if (error) assertRemoteOk(error);
  const byId = new Map(
    (data ?? []).map((row) => {
      const product = mapStorefrontProductRow(row as Record<string, unknown>);
      return [product.id, product] as const;
    }),
  );
  return ids.flatMap((id) => {
    const product = byId.get(id);
    return product ? [product] : [];
  });
}

const getCatalogPage = withCatalogCache(
  "storefront-catalog-page",
  async (args: PageArgs): Promise<PageResult> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase.rpc("storefront_catalog_page", args);
    if (error) assertRemoteOk(error);
    const row = (data ?? {}) as { ids?: unknown; filtered_count?: unknown; page?: unknown };
    const ids = Array.isArray(row.ids) ? row.ids.map(String) : [];
    return {
      products: await getStorefrontProductsInOrder(ids),
      filteredCount: Number(row.filtered_count ?? 0),
      pageIndex: Number(row.page ?? 0),
    };
  },
);

/* ------------------------------------------------------------------ */
/* Rescate de búsqueda por tokens (auditoría 2026-12-13)               */
/* ------------------------------------------------------------------ */

/**
 * El RPC del catálogo exige que la consulta ENTERA aparezca como
 * subcadena contigua del texto buscable del producto: «camara domo
 * hikvison», «grabador 8 canales», «fuente para camaras», «8 channel
 * recorder» y «kit 8 camaras» devolvían 0 aunque el catálogo tiene
 * el producto, porque una palabra de relleno («para»), una palabra
 * que el nombre no repite («canales») o un error de dedo («hikvison»)
 * rompían la subcadena. Este rescate SOLO corre cuando la búsqueda
 * normal da 0: trocea la consulta en tokens con significado, busca
 * cada token por la misma vía del RPC (unión de sus variantes y
 * sinónimos ES/EN), intersecta los conjuntos y aplica filtros, orden
 * y paginación aquí. Lo que hoy funciona no cambia: la búsqueda
 * normal manda y el rescate es solo la red cuando aquella da cero.
 */
const SEARCH_STOPWORDS = new Set([
  "para", "par", "pa", "de", "del", "la", "el", "los", "las", "un",
  "una", "unos", "unas", "con", "sin", "por", "en", "y", "o", "a",
  "al", "que", "the", "of", "for", "with", "and", "or", "quiero",
  "necesito", "busco", "tienen", "venden", "hay", "me", "mi",
]);

const SEARCH_SYNONYMS: Record<string, string[]> = {
  camara: ["camera"],
  camaras: ["camara", "camera"],
  camera: ["camara"],
  cameras: ["camara", "camera"],
  grabador: ["recorder"],
  grabadora: ["recorder"],
  grabadores: ["grabador", "recorder"],
  recorder: ["grabador"],
  canales: ["canal", "channel"],
  canal: ["canales", "channel"],
  channel: ["canal", "canales"],
  channels: ["canal", "canales", "channel"],
  domo: ["dome"],
  dome: ["domo"],
  fuente: ["power"],
  fuentes: ["fuente", "power"],
  disco: ["disk"],
  discos: ["disco", "disk"],
  disk: ["disco"],
  // Videoporteros (auditoría UX 2026-12-14): el catálogo nombra la
  // clase en inglés («video doorbell», «door station», «intercom»)
  // y el cliente en español busca «videoportero», «portero»,
  // «timbre» o «citofono»: sin estos puentes esas búsquedas daban
  // 0-6 resultados habiendo más de 200 videoporteros publicados.
  videoportero: ["doorbell", "intercom", "video door"],
  videoporteros: ["videoportero", "doorbell", "intercom"],
  portero: ["doorbell", "intercom"],
  porteros: ["portero", "doorbell", "intercom"],
  timbre: ["doorbell"],
  timbres: ["timbre", "doorbell"],
  citofono: ["intercom", "doorbell"],
  citofonos: ["citofono", "intercom", "doorbell"],
  // «Interfono» y «telefonillo» son la misma clase en español
  // (auditoría UX 2026-12-15, ronda 5): sin puente daban 0 en la
  // búsqueda completa y en el suggest, con ~200 videoporteros vivos.
  interfono: ["intercom", "doorbell"],
  interfonos: ["interfono", "intercom", "doorbell"],
  telefonillo: ["intercom", "doorbell"],
  telefonillos: ["telefonillo", "intercom", "doorbell"],
  // «Puertos» de un switch: el catálogo usa «port»/«ports» en inglés.
  puertos: ["ports", "port"],
  puerto: ["port", "ports"],
  ports: ["puertos", "puerto"],
  port: ["puerto", "puertos"],
};

function normalizeSearchToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function tokenizeSearchQuery(raw: string): string[] {
  const tokens = normalizeSearchToken(raw)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0)
    .filter((t) => !SEARCH_STOPWORDS.has(t))
    .filter((t) => t.length >= 2 || /^\d$/.test(t));
  return [...new Set(tokens)];
}

/**
 * Sinónimos ES↔EN de un token, para superficies que buscan por su
 * cuenta (el suggest del buscador): la búsqueda completa los aplica
 * vía `tokenVariants`, pero el RPC del suggest busca la frase cruda
 * y sin este puente «citofono» devolvía el desplegable vacío aunque
 * la búsqueda completa rescata 80 productos (auditoría UX ronda 5).
 */
export function searchSynonymsFor(token: string): string[] {
  return SEARCH_SYNONYMS[token] ?? [];
}

function tokenVariants(token: string): string[] {
  const variants = new Set<string>([token]);
  for (const syn of SEARCH_SYNONYMS[token] ?? []) variants.add(syn);
  if (token.length > 3 && token.endsWith("s")) {
    variants.add(token.slice(0, -1));
  }
  if (token.length > 4 && token.endsWith("es")) {
    variants.add(token.slice(0, -2));
  }
  return [...variants];
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const row = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      prev = tmp;
    }
  }
  return row[n];
}

/**
 * Página de ids cruda del RPC (sin hidratar productos), para el rescate.
 * Caché propia de 300 s (auditoría UX 2026-12-15, ronda 3): cada
 * página del RPC cuesta ~1 s de escaneo y una búsqueda rescatada
 * cosecha decenas; con la caché general de 60 s casi todo cliente
 * pagaba la cosecha entera (5-15 s). Los ids de un término apenas
 * cambian y el riesgo está acotado: un producto desactivado se
 * filtra después al hidratar (active=true) y uno recién activado
 * solo tarda en aparecer en la vía de rescate, nunca en la
 * búsqueda normal. Precios y stock NO usan esta caché.
 */
const SEARCH_IDS_CACHE_SECONDS = 300;
const fetchCatalogPageIds = withCatalogCache(
  "storefront-catalog-page-ids",
  async (
    args: ScopeArgs & {
      p_query: string;
      p_page: number;
    },
  ): Promise<{ ids: string[]; total: number }> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase.rpc("storefront_catalog_page", {
      ...args,
      p_tier: "client",
      p_locale: "es",
      p_brand_ids: null,
      p_category_ids: null,
      p_specific_ids: null,
      p_price_min: null,
      p_price_max: null,
      p_stock: null,
      p_discount_only: false,
      p_sort: "relevance",
      p_page_size: 100,
    });
    if (error) assertRemoteOk(error);
    const row = (data ?? {}) as { ids?: unknown; filtered_count?: unknown };
    return {
      ids: Array.isArray(row.ids) ? row.ids.map(String) : [],
      total: Number(row.filtered_count ?? 0),
    };
  },
  SEARCH_IDS_CACHE_SECONDS,
);

const MAX_TOKEN_IDS = 8000;

async function collectIdsForTerm(
  scopeParams: ScopeArgs,
  term: string,
): Promise<Set<string>> {
  // Paralelización (auditoría UX 2026-12-15, ronda 3): la cosecha
  // secuencial página a página hacía que una búsqueda rescatada
  // («camara ip», «kit 8 camaras») tardara 5-15 s en producción.
  // La primera página dice el total; las restantes son
  // independientes y se piden en lotes paralelos acotados. El
  // conjunto de ids resultante es el mismo de antes.
  const ids = new Set<string>();
  const first = await fetchCatalogPageIds({
    ...scopeParams,
    p_query: term,
    p_page: 0,
  });
  for (const id of first.ids) ids.add(id);
  const pageCount = Math.min(Math.ceil(first.total / 100), 80);
  const PAGE_BATCH = 6;
  for (let start = 1; start < pageCount && ids.size < MAX_TOKEN_IDS; start += PAGE_BATCH) {
    const pages: number[] = [];
    for (let p = start; p < Math.min(start + PAGE_BATCH, pageCount); p++) {
      pages.push(p);
    }
    const results = await Promise.all(
      pages.map((p) =>
        fetchCatalogPageIds({ ...scopeParams, p_query: term, p_page: p }),
      ),
    );
    for (const result of results) {
      for (const id of result.ids) ids.add(id);
    }
  }
  return ids;
}

async function collectIdsForToken(
  scopeParams: ScopeArgs,
  token: string,
): Promise<Set<string>> {
  // Las variantes de un token (sinónimos ES/EN, singular/plural)
  // son independientes: se cosechan en paralelo y se unen, igual
  // que antes pero sin pagar cada una en serie.
  const union = new Set<string>();
  const sets = await Promise.all(
    tokenVariants(token).map((variant) =>
      collectIdsForTerm(scopeParams, variant),
    ),
  );
  for (const ids of sets) {
    for (const id of ids) union.add(id);
  }
  if (union.size > MAX_TOKEN_IDS) {
    return new Set([...union].slice(0, MAX_TOKEN_IDS));
  }
  return union;
}

function correctTokenFromVocab(
  token: string,
  vocab: string[],
): string | null {
  if (token.length < 4) return null;
  const maxDist = token.length >= 7 ? 2 : 1;
  let best: string | null = null;
  let bestDist = maxDist + 1;
  for (const word of vocab) {
    if (Math.abs(word.length - token.length) > maxDist) continue;
    const d = levenshtein(token, word);
    if (d > 0 && d < bestDist) {
      best = word;
      bestDist = d;
    }
  }
  return best;
}

async function getStorefrontProductsInOrderChunked(
  ids: string[],
): Promise<StorefrontProduct[]> {
  // Hidratación en lotes paralelos acotados (mismo orden y mismo
  // resultado que la pasada secuencial de trozos de 100).
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) {
    chunks.push(ids.slice(i, i + 100));
  }
  const out: StorefrontProduct[] = [];
  const CHUNK_BATCH = 4;
  for (let start = 0; start < chunks.length; start += CHUNK_BATCH) {
    const results = await Promise.all(
      chunks
        .slice(start, start + CHUNK_BATCH)
        .map((chunk) => getStorefrontProductsInOrder(chunk)),
    );
    for (const products of results) out.push(...products);
  }
  return out;
}

/** Vocabulario genérico de clase de producto (ES/EN) del rescate. */
const GENERIC_SEARCH_VOCAB = [
  "camara", "camaras", "camera", "grabador", "recorder", "domo",
  "dome", "bullet", "turret", "fuente", "disco", "duro", "kit",
  "nvr", "dvr", "xvr", "switch", "poe", "alarma", "sensor",
  "barrera", "motor", "porton", "canales", "canal", "channel",
  "videoportero", "portero", "timbre", "citofono", "interfono",
  "telefonillo", "puertos",
  "intercom", "doorbell",
] as const;

/**
 * Palabras descriptivas corrientes de una consulta de compra: aunque
 * el catálogo no las use tal cual, NO son una marca ni un modelo y
 * nunca se señalan como «sin coincidencia» (el aviso de la ronda 30
 * es para marcas/modelos que no se venden, no para adjetivos).
 */
const SEARCH_DESCRIPTIVE_WORDS = new Set([
  "barato", "barata", "baratos", "baratas", "bueno", "buena",
  "buenos", "buenas", "grande", "grandes", "pequeno", "pequena",
  "nuevo", "nueva", "nuevos", "nuevas", "economico", "economica",
  "calidad", "oferta", "ofertas", "descuento", "descuentos",
  "envio", "gratis", "instalar", "instalacion", "installation",
  "cheap", "good", "best", "big", "small", "new", "sale",
  "discount", "shipping", "free", "install",
]);

/**
 * Términos de la búsqueda SIN ninguna coincidencia en el catálogo
 * (ronda UX 30, 2026-12-17): «Eagle Eye CMVR 620» devolvía 63
 * productos de otras marcas y «Zorblax camara» 1,153, sin ningún
 * aviso, como si lo pedido existiera. Un término cuenta como
 * coincidente si alguna de sus variantes (sinónimos, singular) trae
 * al menos un producto en la primera página del RPC (cacheada), o
 * si su corrección ortográfica contra el vocabulario real trae
 * productos («hikvison» → Hikvision NO se señala). Ante cualquier
 * error se asume coincidencia: un aviso falso es peor que ninguno.
 */
async function findUnmatchedSearchTerms(
  scopeParams: ScopeArgs,
  rawQuery: string,
  vocabWords: string[],
): Promise<string[]> {
  const tokens = tokenizeSearchQuery(rawQuery);
  const collectTokens =
    tokens.length > 1 ? tokens.filter((t) => !/^\d$/.test(t)) : tokens;
  const candidates = collectTokens.filter(
    (t) => t.length >= 3 && !SEARCH_DESCRIPTIVE_WORDS.has(t),
  );
  if (candidates.length === 0) return [];
  const termHasHits = async (term: string): Promise<boolean> => {
    try {
      const first = await fetchCatalogPageIds({
        ...scopeParams,
        p_query: term,
        p_page: 0,
      });
      return first.total > 0;
    } catch {
      return true;
    }
  };
  const checks = await Promise.all(
    candidates.map(async (token) => {
      const direct = await Promise.all(
        tokenVariants(token).map(termHasHits),
      );
      if (direct.some(Boolean)) return null;
      const corrected = correctTokenFromVocab(token, vocabWords);
      if (corrected && corrected !== token) {
        const viaCorrection = await Promise.all(
          tokenVariants(corrected).map(termHasHits),
        );
        if (viaCorrection.some(Boolean)) return null;
      }
      return token;
    }),
  );
  return checks.filter((x): x is string => x !== null);
}

async function tokenSearchFallback(input: {
  scopeParams: ScopeArgs;
  query: string;
  tier: StorefrontPriceTier;
  locale: Locale;
  brandIds: string[];
  categoryIds: string[];
  specificIds: string[];
  priceMin: number | null;
  priceMax: number | null;
  stock: string[];
  discountOnly: boolean;
  sort: StorefrontCatalogSort;
  page: number;
  pageSize: number;
  vocabBrands: string[];
}): Promise<PageResult | null> {
  const tokens = tokenizeSearchQuery(input.query);
  if (tokens.length === 0) return null;

  const vocab = new Set<string>([
    ...input.vocabBrands.flatMap((name) =>
      tokenizeSearchQuery(name).length > 0
        ? normalizeSearchToken(name).split(/[^a-z0-9]+/).filter(Boolean)
        : [],
    ),
    ...GENERIC_SEARCH_VOCAB,
  ]);

  // Rendimiento (auditoría UX 2026-12-14): un dígito suelto («8» en
  // «switch poe 8 puertos») como subcadena calza con miles de
  // productos y su cosecha de ids es la parte cara del rescate (la
  // página tardaba 4-8 s y una primera pasada devolvió 0 al fallar
  // por dentro). Con más tokens presentes, el dígito NO se cosecha:
  // sigue puntuando en el ranking por nombre (tokenHitScore usa la
  // lista completa de tokens), que es donde aporta.
  const collectTokens =
    tokens.length > 1 ? tokens.filter((t) => !/^\d$/.test(t)) : tokens;
  const sets: Set<string>[] = [];
  for (const token of collectTokens) {
    let set = await collectIdsForToken(input.scopeParams, token);
    if (set.size === 0) {
      const corrected = correctTokenFromVocab(token, [...vocab]);
      if (corrected && corrected !== token) {
        set = await collectIdsForToken(input.scopeParams, corrected);
      }
    }
    sets.push(set);
  }
  // Un token sin ningún resultado (una palabra que el catálogo no
  // usa) no puede vaciar la búsqueda si los demás sí resuelven:
  // se aparta y mandan los que sí tienen.
  const nonEmpty = sets.filter((s) => s.size > 0);
  if (nonEmpty.length === 0) return null;
  // La intersección estricta dejaba fuera la clase pedida cuando
  // los demás tokens son de PROPÓSITO: en «fuente para camaras»
  // las fuentes reales no dicen «camaras» en su registro y la
  // intersección solo dejaba cámaras (que sí mencionan su fuente
  // de poder). El pool es la unión, con la intersección completa
  // primero, y el orden final lo decide el acierto en el NOMBRE
  // (tokenHitScore, con el primer token pesando triple): la clase
  // nombrada manda sobre el propósito.
  const matchedCount = new Map<string, number>();
  for (const set of nonEmpty) {
    for (const id of set) {
      matchedCount.set(id, (matchedCount.get(id) ?? 0) + 1);
    }
  }
  const firstSet = nonEmpty[0];
  const fullMatch: string[] = [];
  const rest: string[] = [];
  for (const [id, count] of matchedCount) {
    if (count === nonEmpty.length) fullMatch.push(id);
    else if (firstSet.has(id) || count >= 2) rest.push(id);
  }
  let ids = [...fullMatch, ...rest];
  if (ids.length === 0) return null;
  ids = ids.slice(0, 2000);

  let products = await getStorefrontProductsInOrderChunked(ids);

  if (input.specificIds.length > 0) {
    const supabase = await getCatalogSupabase();
    const withSpec = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase
        .from("product_characteristic_values")
        .select("product_id")
        .in("characteristic_specific_id", input.specificIds)
        .in("product_id", ids.slice(i, i + 200));
      if (error) assertRemoteOk(error);
      for (const row of (data ?? []) as { product_id: string }[]) {
        withSpec.add(String(row.product_id));
      }
    }
    products = products.filter((p) => withSpec.has(p.id));
  }

  const unitOf = (p: StorefrontProduct) =>
    resolveStorefrontUnitPrice(p, input.tier);
  products = products.filter((p) => {
    if (
      input.brandIds.length > 0 &&
      !input.brandIds.includes(p.brand_id)
    ) {
      return false;
    }
    if (
      input.categoryIds.length > 0 &&
      !(p.category_id && input.categoryIds.includes(p.category_id))
    ) {
      return false;
    }
    const unit = unitOf(p);
    if (input.priceMin !== null && unit < input.priceMin) return false;
    if (input.priceMax !== null && unit > input.priceMax) return false;
    if (input.discountOnly) {
      const base =
        input.tier === "business" ? p.price_business : p.price_client;
      const pct =
        input.tier === "business"
          ? p.discount_business_pct
          : p.discount_client_pct;
      if (!(pct > 0 && unit < base)) return false;
    }
    if (input.stock.length > 0) {
      const stockOk =
        (input.stock.includes("in_stock") && p.stock > 0) ||
        (input.stock.includes("low") && p.stock > 0 && p.stock <= 5) ||
        (input.stock.includes("out") && p.stock === 0);
      if (!stockOk) return false;
    }
    return true;
  });

  const nameOf = (p: StorefrontProduct) =>
    normalizeSearchToken(
      storefrontLocalizedText(input.locale, p.name, p.name_en),
    );
  // Acierto por PALABRA COMPLETA, no por subcadena: con subcadena,
  // la variante «power» de «fuente» calzaba dentro de «Powered by
  // DarkFighter» y todas las cámaras Hikvision puntuaban como si
  // fueran la fuente pedida (verificado contra la base, 2026-12-13:
  // 19 cámaras con 4 puntos sobre las fuentes reales con 3).
  const tokenVariantRes = tokens.map((token) =>
    tokenVariants(token).map(
      (v) =>
        new RegExp(
          `(^|[^a-z0-9])${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`,
        ),
    ),
  );
  const tokenHitScore = (p: StorefrontProduct) => {
    const haystack = normalizeSearchToken(
      `${storefrontLocalizedText(input.locale, p.name, p.name_en)} ${p.name} ${p.name_en ?? ""} ${p.sku}`,
    );
    let score = 0;
    tokenVariantRes.forEach((res, idx) => {
      if (res.some((re) => re.test(haystack))) {
        // El primer token nombra la CLASE pedida («fuente» en
        // «fuente para camaras»): su acierto en el nombre manda
        // sobre los tokens de propósito, que las fichas de las
        // cámaras también mencionan (auditoría 2026-12-13: la
        // búsqueda devolvía cámaras por encima de las fuentes).
        score += idx === 0 ? 3 : 1;
      }
    });
    return score;
  };
  // Posición de la clase pedida dentro del nombre localizado: un
  // accesorio «para cámara domo» menciona la clase al final, como
  // propósito, mientras la cámara domo real la nombra al principio.
  // Sin este desempate, el orden alfabético ponía las cajas de
  // conexiones y bases (B/C) por delante de las cámaras domo reales
  // en «camara domo hikvison» (ronda UX 20, 2026-12-16, cazado en
  // sesión de navegador y confirmado por HTTP limpio).
  const classPosition = (p: StorefrontProduct) => {
    const name = nameOf(p);
    let best = 1000;
    tokenVariantRes.forEach((res, idx) => {
      for (const re of res) {
        const m = re.exec(name);
        if (m) {
          const pos = idx === 0 ? m.index : 500 + m.index;
          if (pos < best) best = pos;
          break;
        }
      }
    });
    return best;
  };
  const byName = (a: StorefrontProduct, b: StorefrontProduct) =>
    nameOf(a).localeCompare(nameOf(b)) || a.id.localeCompare(b.id);
  products.sort((a, b) => {
    switch (input.sort) {
      case "price_asc":
        return unitOf(a) - unitOf(b) || byName(a, b);
      case "price_desc":
        return unitOf(b) - unitOf(a) || byName(a, b);
      case "name_asc":
        return byName(a, b);
      case "name_desc":
        return -byName(a, b);
      case "date_desc":
        return b.updated_at.localeCompare(a.updated_at) || byName(a, b);
      case "date_asc":
        return a.updated_at.localeCompare(b.updated_at) || byName(a, b);
      default:
        return (
          tokenHitScore(b) - tokenHitScore(a) ||
          (matchedCount.get(b.id) ?? 0) - (matchedCount.get(a.id) ?? 0) ||
          classPosition(a) - classPosition(b) ||
          byName(a, b)
        );
    }
  });

  const total = products.length;
  const size = Math.min(Math.max(input.pageSize, 1), 100);
  const lastPage = Math.max(Math.ceil(total / size) - 1, 0);
  const idx = Math.min(Math.max(input.page, 0), lastPage);
  return {
    products: products.slice(idx * size, (idx + 1) * size),
    filteredCount: total,
    pageIndex: idx,
  };
}

/**
 * Página del catálogo de tienda: filtra, ordena y pagina en la base de datos
 * con el estado de la URL, y devuelve solo los productos visibles.
 */
export async function loadStorefrontCatalogPage(
  scope: StorefrontCatalogScope,
  searchParams: Record<string, string | string[] | undefined>,
  priceTier: StorefrontPriceTier,
  locale: Locale,
): Promise<StorefrontCatalogPageData> {
  const query = parseStorefrontCatalogQuery(searchParams);
  // Orden de vitrina (Jose, 2026-12-16): sin un orden elegido por el
  // visitante y sin búsqueda manda el orden de la tienda del RPC
  // («relevance» = Destacados: con stock primero, categoría A–Z, marca
  // A–Z y precio de mayor a menor dentro de cada marca). El «price_desc»
  // puro que se forzaba aquí desde el 2026-12-03 mezclaba marcas y
  // categorías en un solo río de precios y Jose lo reportó como «todo
  // mezclado». Requiere aplicada en Supabase la migración
  // sql-orden-catalogo-20261216.sql; sin ella, «relevance» cae al orden
  // base alfabético del RPC, así que este cambio se despliega DESPUÉS
  // de correr esa migración.
  const effectiveSort: StorefrontCatalogSort = query.sort;
  const scopeParams = scopeArgs(scope);
  const nonEmpty = (list: string[]) => (list.length > 0 ? list : null);
  // El idioma solo cambia el resultado al buscar u ordenar por nombre; fuera de eso
  // se fija para que ambos idiomas compartan la misma entrada de caché.
  const localeMatters = query.q !== "" || query.sort === "name_asc" || query.sort === "name_desc";

  const [facets, page, filterGeneralIds] = await Promise.all([
    getCatalogFacets(scopeParams),
    getCatalogPage({
      ...scopeParams,
      p_tier: priceTier,
      p_locale: localeMatters ? locale : "es",
      p_query: query.q || null,
      p_brand_ids: nonEmpty(query.brandIds),
      p_category_ids: nonEmpty(query.categoryIds),
      p_specific_ids: nonEmpty(query.specificIds),
      p_price_min: parseStorefrontCatalogPrice(query.priceMin),
      p_price_max: parseStorefrontCatalogPrice(query.priceMax),
      p_stock: nonEmpty(query.stock),
      p_discount_only: query.discountOnly,
      p_sort: effectiveSort,
      p_page: query.page,
      p_page_size: query.pageSize,
    }),
    scope.kind === "all"
      ? getMainCatalogFilterGeneralIds()
      : Promise.resolve([] as string[]),
  ]);

  // Solo el catálogo principal acota los generales ofrecidos como filtro;
  // el resto de listados conserva todas las facetas de su ámbito.
  const visibleFacets: StorefrontCatalogFacets =
    filterGeneralIds.length > 0
      ? {
          ...facets,
          specifics: facets.specifics.filter((s) =>
            filterGeneralIds.includes(s.general_id),
          ),
        }
      : facets;

  // Rescate por tokens: cuando la búsqueda normal (subcadena
  // completa en el RPC) devolvió cero con una consulta escrita, y
  // también cuando devolvió tan poco que engaña (auditoría UX
  // 2026-12-14): «camara ip» daba 11 resultados y «videoportero» 4
  // porque la frase exacta casi no aparece en los nombres, pero el
  // catálogo tiene cientos de productos para esos tokens, y el
  // rescate nunca corría por no ser cero exacto. El rescate solo
  // sustituye si encuentra MÁS que la búsqueda normal. Las
  // consultas con pinta de modelo exacto (dígitos con guion o
  // barra: «DS-7616NI-Q2/16P») quedan fuera del rescate por poco:
  // ahí los pocos resultados SON el modelo pedido y su familia.
  let effectivePage = page;
  const modelLikeQuery = /\d/.test(query.q) && /[-/]/.test(query.q);
  const lowCountRescue =
    page.filteredCount > 0 && page.filteredCount < 20 && !modelLikeQuery;
  // Búsqueda por MODELO EXACTO: el producto cuyo SKU es el modelo
  // buscado va PRIMERO (auditoría UX ronda 9, 2026-12-16). El RPC
  // ordena la búsqueda por nombre y los kits que CONTIENEN el
  // modelo (su nombre empieza por el modelo de la cámara del kit)
  // salían antes que el producto suelto: «DS-7616NI-Q2/16P»
  // devolvía 5 kits antes que el NVR suelto, que es lo que el
  // cliente que teclea un modelo busca. El suggest ya ordenaba
  // así; la página de resultados no. Solo con el orden por
  // defecto (un orden explícito del visitante manda): primero el
  // SKU exacto, luego los SKU que empiezan por el modelo,
  // conservando el orden relativo del resto. Si el conjunto cabe
  // en una página de 100 se trae entero y se corta la página
  // pedida aquí; si no cabe, se reordena la página servida.
  if (
    query.q &&
    modelLikeQuery &&
    effectiveSort === "relevance" &&
    page.filteredCount > 1
  ) {
    const modelKey = (value: string) =>
      value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
    const qKey = modelKey(query.q);
    if (qKey.length >= 4) {
      const rankOf = (p: StorefrontProduct) => {
        const skuKey = modelKey(p.sku ?? "");
        if (skuKey === qKey) return 0;
        if (skuKey.startsWith(qKey)) return 1;
        return 2;
      };
      const reorder = (list: StorefrontProduct[]) =>
        list
          .map((p, i) => ({ p, i, r: rankOf(p) }))
          .sort((a, b) => a.r - b.r || a.i - b.i)
          .map((x) => x.p);
      try {
        if (page.filteredCount <= 100) {
          const all = await getCatalogPage({
            ...scopeParams,
            p_tier: priceTier,
            p_locale: localeMatters ? locale : "es",
            p_query: query.q || null,
            p_brand_ids: nonEmpty(query.brandIds),
            p_category_ids: nonEmpty(query.categoryIds),
            p_specific_ids: nonEmpty(query.specificIds),
            p_price_min: parseStorefrontCatalogPrice(query.priceMin),
            p_price_max: parseStorefrontCatalogPrice(query.priceMax),
            p_stock: nonEmpty(query.stock),
            p_discount_only: query.discountOnly,
            p_sort: effectiveSort,
            p_page: 0,
            p_page_size: 100,
          });
          if (
            all.filteredCount === page.filteredCount &&
            all.products.some((p) => rankOf(p) < 2)
          ) {
            const ordered = reorder(all.products);
            const size = Math.min(Math.max(query.pageSize, 1), 100);
            const last = Math.max(Math.ceil(ordered.length / size) - 1, 0);
            const idx = Math.min(Math.max(query.page, 0), last);
            effectivePage = {
              products: ordered.slice(idx * size, (idx + 1) * size),
              filteredCount: page.filteredCount,
              pageIndex: idx,
            };
          }
        } else if (page.products.some((p) => rankOf(p) < 2)) {
          effectivePage = { ...page, products: reorder(page.products) };
        }
      } catch (error) {
        console.error("[catalog] fallo el reorden por modelo exacto:", error);
      }
    }
  }
  // Orden de vitrina de la marca CAME (orden de Jose, 2026-12-18):
  // al entrar a la marca, lo primero que se ve es la AUTOMATIZACIÓN
  // (portones, barreras, torniquetes, bolardos y puertas automáticas),
  // después el resto de equipos y AL FINAL los repuestos, porque los
  // ejecutivos de CAME revisan este catálogo y el río por defecto
  // abría con las tarjetas técnicas de repuesto (597 de 1,251
  // productos). La agrupación manda con CUALQUIER ordenamiento
  // (refuerzo de Jose tras la ronda UX 59, 2026-12-19): la primera
  // versión solo agrupaba con el orden por defecto («relevance») y
  // cualquier «sort» explícito enterraba la automatización, tanto
  // el elegido en el selector como el recordado del visitante que
  // el cliente aplica al montar (lib/catalog-prefs), que aterrizaba
  // en «/brands/came?sort=price_asc» con 6 repuestos y accesorios
  // abriendo la página. Ahora el orden elegido ordena DENTRO de
  // cada grupo y los grupos no se mueven: automatización primero,
  // resto después, repuestos al final, en la primera pantalla y en
  // la paginación. Solo queda fuera la búsqueda escrita: si el
  // visitante busca un modelo dentro de la marca, su búsqueda
  // manda. La clasificación fina NO puede salir solo del tipo de
  // marca: CAME clasifica cada repuesto bajo la línea a la que
  // pertenece (la junta de cadena 009CGIU es tipo «portones»), y la
  // primera versión de esta vitrina, que agrupaba solo por tipo,
  // dejaba 224 repuestos de línea dentro del bloque de
  // automatización (la ronda 59 los vio abriendo la página incluso
  // sin «sort», disimulados por el orden de relevancia, que pone el
  // precio mayor primero). Los grupos salen de
  // lib/came-automation-equipment (clasificación de envíos CAME
  // verificada producto por producto): grupo 0 = equipos de
  // automatización (y, hasta que la regeneración los clasifique,
  // los productos de tipo de automatización aún no marcados como
  // repuesto de línea); grupo 2 = la división «repuestos» y los
  // repuestos de línea; grupo 1 = el resto de la marca. Dentro de
  // cada grupo se conserva el orden que traiga el conjunto (el del
  // RPC con el «sort» efectivo, estable). Como el RPC pagina antes
  // de ordenar, se trae el conjunto filtrado completo en páginas
  // de 100 (mismo patrón que el reorden por modelo exacto) y se
  // pagina aquí.
  if (
    scope.kind === "brand" &&
    scope.brandSlug === "came" &&
    !query.q &&
    page.filteredCount > 1
  ) {
    const CAME_AUTOMATION_TYPE_SLUGS = new Set([
      "portones",
      "barreras",
      "torniquetes",
      "bolardos",
      "puertas-automaticas",
    ]);
    const cameGroupOf = (p: StorefrontProduct): number => {
      if (CAME_AUTOMATION_EQUIPMENT_SKUS.has(p.sku)) return 0;
      if (CAME_LINE_SPARE_SKUS.has(p.sku)) return 2;
      const typeSlug = p.brand_type_slug ?? "";
      if (typeSlug === "repuestos") return 2;
      if (CAME_AUTOMATION_TYPE_SLUGS.has(typeSlug)) return 0;
      return 1;
    };
    try {
      const PAGE = 100;
      const pageCount = Math.ceil(page.filteredCount / PAGE);
      const all: StorefrontProduct[] = [];
      let consistent = true;
      for (let p = 0; p < pageCount; p++) {
        const chunk = await getCatalogPage({
          ...scopeParams,
          p_tier: priceTier,
          p_locale: localeMatters ? locale : "es",
          p_query: null,
          p_brand_ids: nonEmpty(query.brandIds),
          p_category_ids: nonEmpty(query.categoryIds),
          p_specific_ids: nonEmpty(query.specificIds),
          p_price_min: parseStorefrontCatalogPrice(query.priceMin),
          p_price_max: parseStorefrontCatalogPrice(query.priceMax),
          p_stock: nonEmpty(query.stock),
          p_discount_only: query.discountOnly,
          p_sort: effectiveSort,
          p_page: p,
          p_page_size: PAGE,
        });
        if (chunk.filteredCount !== page.filteredCount) {
          consistent = false;
          break;
        }
        all.push(...chunk.products);
      }
      if (consistent && all.length === page.filteredCount) {
        const ordered = all
          .map((p, i) => ({ p, i, g: cameGroupOf(p) }))
          .sort((a, b) => a.g - b.g || a.i - b.i)
          .map((x) => x.p);
        const size = Math.min(Math.max(query.pageSize, 1), 100);
        const last = Math.max(Math.ceil(ordered.length / size) - 1, 0);
        const idx = Math.min(Math.max(query.page, 0), last);
        effectivePage = {
          products: ordered.slice(idx * size, (idx + 1) * size),
          filteredCount: page.filteredCount,
          pageIndex: idx,
        };
      }
    } catch (error) {
      console.error("[catalog] fallo el orden de vitrina CAME:", error);
    }
  }
  if (query.q && (page.filteredCount === 0 || lowCountRescue)) {
    try {
      const rescued = await tokenSearchFallback({
        scopeParams,
        query: query.q,
        tier: priceTier,
        locale,
        brandIds: query.brandIds,
        categoryIds: query.categoryIds,
        specificIds: query.specificIds,
        priceMin: parseStorefrontCatalogPrice(query.priceMin),
        priceMax: parseStorefrontCatalogPrice(query.priceMax),
        stock: query.stock,
        discountOnly: query.discountOnly,
        sort: effectiveSort,
        page: query.page,
        pageSize: query.pageSize,
        vocabBrands: facets.brands.flatMap((b) =>
          [b.name, b.name_en ?? ""].filter(Boolean),
        ),
      });
      if (rescued && rescued.filteredCount > page.filteredCount) {
        effectivePage = rescued;
      }
    } catch (error) {
      console.error("[catalog] fallo el rescate de búsqueda:", error);
    }
  }

  // Aviso de términos sin coincidencia (ronda UX 30): solo en el
  // catálogo general con búsqueda escrita y con resultados que
  // mostrar (con cero resultados ya manda el estado vacío).
  let unmatchedSearchTerms: string[] | undefined;
  if (query.q && scope.kind === "all" && effectivePage.filteredCount > 0) {
    try {
      const vocabWords = [
        ...facets.brands.flatMap((b) =>
          normalizeSearchToken(b.name)
            .split(/[^a-z0-9]+/)
            .filter(Boolean),
        ),
        ...facets.categories.flatMap((c) =>
          normalizeSearchToken(c.name ?? "")
            .split(/[^a-z0-9]+/)
            .filter(Boolean),
        ),
        ...GENERIC_SEARCH_VOCAB,
        ...Object.keys(SEARCH_SYNONYMS),
        ...Object.values(SEARCH_SYNONYMS).flatMap((values) =>
          values.flatMap((v) =>
            normalizeSearchToken(v).split(/[^a-z0-9]+/).filter(Boolean),
          ),
        ),
      ];
      const unmatched = await findUnmatchedSearchTerms(
        scopeParams,
        query.q,
        vocabWords,
      );
      if (unmatched.length > 0) unmatchedSearchTerms = unmatched;
    } catch (error) {
      console.error("[catalog] fallo el aviso de términos sin coincidencia:", error);
    }
  }

  const products = await attachJudgemeSummaries(effectivePage.products);
  const data: StorefrontCatalogPageData = {
    products,
    facets: visibleFacets,
    filteredCount: effectivePage.filteredCount,
    query: { ...query, page: effectivePage.pageIndex },
    locale,
    unmatchedSearchTerms,
  };
  // Regla de Jose (auditoría 2026-12-13): el precio de compañía NUNCA sale
  // del servidor para quien no tiene cuenta de compañía aprobada. Antes
  // solo el árbol público (pub) saneaba y las rutas dinámicas servían el
  // DTO completo con `price_business` real en el HTML/RSC. Ahora el
  // saneado se aplica aquí, en el servidor, para todo tier que no sea
  // «business», en listados y en el buscador por igual.
  return priceTier === "business" ? data : toPublicCatalogPageData(data);
}
