import "server-only";

import type { Locale } from "@/components/i18n/translations";
import { plainTextFromHtml } from "@/lib/plainTextFromHtml";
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

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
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

/**
 * Busca en el catálogo vivo lo relacionado con el mensaje y devuelve las
 * tarjetas (para el widget) y el texto de contexto (para el modelo).
 */
export async function buildChatCatalogContext(
  message: string,
  locale: Locale,
): Promise<ChatCatalogContext> {
  const cards = await searchCards(message, locale);
  if (cards.length === 0) {
    return { cards, contextText: "" };
  }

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
    "PRODUCTOS DEL CATÁLOGO RELACIONADOS CON LA CONSULTA (datos reales, precios públicos):",
    listing,
    ...(detailTexts.length
      ? ["", "FICHAS DE LOS PRIMEROS RESULTADOS:", ...detailTexts]
      : []),
  ].join("\n");

  return { cards, contextText };
}
