import { getNavigationData } from "@/modules/navigation/navigation.service";
import { storefrontPrimaryImageUrl } from "@/modules/catalog/storefront-products.service";
import {
  getStorefrontProductsInOrder,
  searchSynonymsFor,
} from "@/modules/catalog/storefront-catalog.service";
import {
  storefrontLocalizedText,
  storefrontProductDisplayName,
} from "@/modules/catalog/storefront-product.shared";
import type { Locale } from "@/components/i18n/translations";
import { assertRemoteOk } from "@/lib/errors/rsc-network-error";
import { getCatalogSupabase, withCatalogCache } from "@/lib/supabaseCatalogClient";

export type SearchSuggestionProduct = {
  id: string;
  title: string;
  sku: string;
  brand: string;
  category: string | null;
  url: string;
  imageUrl: string | null;
  price: number;
  priceBusiness: number;
  stock: number;
  discountBusinessPct: number;
  discountClientPct: number;
};

export type SearchSuggestionLink = {
  id: string;
  title: string;
  subtitle?: string;
  url: string;
};

export type SearchSuggestions = {
  query: string;
  products: SearchSuggestionProduct[];
  brands: SearchSuggestionLink[];
  categories: SearchSuggestionLink[];
};

const PRODUCT_LIMIT = 6;
const BRAND_LIMIT = 4;
const CATEGORY_LIMIT = 5;

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function scoreSuggestion(query: string, values: Array<string | null | undefined>) {
  let best = 0;
  for (const raw of values) {
    const value = normalizeSearchText(raw ?? "");
    if (!value) continue;
    if (value === query) best = Math.max(best, 120);
    else if (value.startsWith(query)) best = Math.max(best, 90);
    else if (value.includes(query)) best = Math.max(best, 60);
  }
  return best;
}

/**
 * Productos sugeridos: la puntuación (misma que `scoreSuggestion`) y el corte a
 * `PRODUCT_LIMIT` se hacen en SQL; solo se cargan los productos devueltos.
 */
const listSuggestedProducts = withCatalogCache(
  "storefront-search-suggest",
  async (query: string, locale: Locale) => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase.rpc("storefront_search_suggest", {
      p_query: query,
      p_locale: locale,
      p_limit: PRODUCT_LIMIT,
    });
    if (error) assertRemoteOk(error);
    const ids = Array.isArray(data) ? (data as unknown[]).map(String) : [];
    return getStorefrontProductsInOrder(ids);
  },
);

const SUGGEST_STOPWORDS = new Set([
  "para", "par", "de", "del", "la", "el", "los", "las", "un", "una",
  "con", "sin", "por", "en", "y", "o", "que", "the", "of", "for",
  "with", "and", "quiero", "necesito", "busco", "tienen", "venden",
  "hay", "mi",
]);

function suggestTokens(query: string): string[] {
  const tokens = query
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !SUGGEST_STOPWORDS.has(t));
  return [...new Set(tokens)];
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

/** Corrección de un token contra el vocabulario de marcas reales. */
function correctSuggestToken(token: string, vocab: string[]): string | null {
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

export async function getCatalogSearchSuggestions(
  rawQuery: string,
  locale: Locale,
): Promise<SearchSuggestions> {
  const query = normalizeSearchText(rawQuery).slice(0, 80);
  if (!query) {
    return { query: "", products: [], brands: [], categories: [] };
  }

  const [initialProducts, navigation] = await Promise.all([
    listSuggestedProducts(query, locale),
    getNavigationData(),
  ]);

  // Rescate del autocompletado (auditoría UX 2026-12-14): el RPC de
  // sugerencias busca la consulta ENTERA como frase, así que lo que
  // el cliente escribe de verdad («camara domo hikvison», «kit 8
  // camaras») devolvía el desplegable vacío aunque la página de
  // resultados sí encuentra esos productos con su rescate por
  // tokens. Si la frase no dio productos, se busca por tokens con
  // significado (y su corrección contra las marcas reales) y se
  // unen los resultados en el orden de los tokens.
  let products = initialProducts;
  if (products.length === 0) {
    const brandVocab = navigation.brands.flatMap((brand) =>
      normalizeSearchText(`${brand.name} ${brand.nameEn ?? ""}`)
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4),
    );
    const terms: string[] = [];
    for (const token of suggestTokens(query)) {
      terms.push(token);
      const corrected = correctSuggestToken(token, brandVocab);
      if (corrected && corrected !== token) terms.push(corrected);
      // Puente de sinónimos de la búsqueda completa (ronda 5): sin
      // él, «citofono»/«interfono» quedaban en cero aquí aunque la
      // página de resultados sí los rescata a intercom/doorbell.
      for (const syn of searchSynonymsFor(token)) {
        if (!terms.includes(syn)) terms.push(syn);
      }
      if (terms.length >= 6) break;
    }
    if (terms.length > 0) {
      const seen = new Set<string>();
      const merged: typeof products = [];
      for (const term of terms.slice(0, 6)) {
        const found = await listSuggestedProducts(term, locale);
        for (const product of found) {
          if (seen.has(product.id)) continue;
          seen.add(product.id);
          merged.push(product);
          if (merged.length >= PRODUCT_LIMIT) break;
        }
        if (merged.length >= PRODUCT_LIMIT) break;
      }
      products = merged;
    }
  }

  // Para marcas y categorías manda también el acierto por token:
  // con la frase entera, «camara domo hikvison» no puntúa contra la
  // marca Hikvision y el desplegable quedaba sin la marca pedida.
  const brandVocab = navigation.brands.flatMap((brand) =>
    normalizeSearchText(`${brand.name} ${brand.nameEn ?? ""}`)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4),
  );
  const scoringTerms: string[] = [];
  for (const token of suggestTokens(query)) {
    scoringTerms.push(token);
    const corrected = correctSuggestToken(token, brandVocab);
    if (corrected && corrected !== token) scoringTerms.push(corrected);
    // Los sinónimos también puntúan: la categoría «Intercom» debe
    // salir cuando el cliente escribe «citofono» (ronda 5).
    for (const syn of searchSynonymsFor(token)) {
      if (!scoringTerms.includes(syn)) scoringTerms.push(syn);
    }
  }
  const scoreWithTerms = (values: Array<string | null | undefined>) =>
    Math.max(
      scoreSuggestion(query, values),
      ...scoringTerms.map((term) => scoreSuggestion(term, values)),
    );

  const productMatches = products.map((product) => ({
    id: product.id,
    title: storefrontProductDisplayName(product, locale),
    sku: product.sku,
    brand: storefrontLocalizedText(locale, product.brand_name, product.brand_name_en),
    category: product.category_name
      ? storefrontLocalizedText(locale, product.category_name, product.category_name_en)
      : null,
    url: `/products/${product.slug}`,
    imageUrl: storefrontPrimaryImageUrl(product),
    price: product.price_client,
    priceBusiness: product.price_business,
    stock: product.stock,
    discountBusinessPct: product.discount_business_pct,
    discountClientPct: product.discount_client_pct,
  }));

  const brandMatches = navigation.brands
    .map((brand) => {
      const title = storefrontLocalizedText(locale, brand.name, brand.nameEn);
      return {
        id: brand.id,
        title,
        url: `/brands/${brand.slug}`,
        score: scoreWithTerms([title, brand.name, brand.nameEn, brand.slug]),
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, BRAND_LIMIT)
    .map(({ score: _score, ...item }) => item);

  const categoryCandidates = navigation.catalogCategories.flatMap((category) => {
    const categoryTitle = storefrontLocalizedText(
      locale,
      category.name,
      category.nameEn,
    );
    return [
      {
        id: category.id,
        title: categoryTitle,
        url: `/catalog/${category.slug}`,
        score: scoreWithTerms([
          categoryTitle,
          category.name,
          category.nameEn,
          category.slug,
        ]),
      },
      ...category.subcategories.map((subcategory) => {
        const title = storefrontLocalizedText(
          locale,
          subcategory.name,
          subcategory.nameEn,
        );
        return {
          id: subcategory.id,
          title,
          subtitle: categoryTitle,
          url: `/catalog/${category.slug}/${subcategory.slug}`,
          score: scoreWithTerms([
            title,
            subcategory.name,
            subcategory.nameEn,
            subcategory.slug,
            categoryTitle,
          ]),
        };
      }),
    ];
  });

  const categoryMatches = categoryCandidates
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, CATEGORY_LIMIT)
    .map(({ score: _score, ...item }) => item);

  return {
    query,
    products: productMatches,
    brands: brandMatches,
    categories: categoryMatches,
  };
}
