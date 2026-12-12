/**
 * Parser del HTML del widget de reseñas de Judge.me (API v1,
 * `GET /api/v1/widgets/product_review`).
 *
 * La API JSON de reseñas (`GET /api/v1/reviews`) exige el token PRIVADO de
 * Judge.me; con el token PÚBLICO la vía oficial de lectura para escaparate
 * son los endpoints de widgets, que devuelven el HTML completo y saneado
 * del widget. Ese HTML es la misma pieza que Judge.me guarda en el
 * metafield `judgeme.widget` de cada producto, y su estructura es estable:
 *
 * - La raíz `.jdgm-rev-widg` trae `data-average-rating` y
 *   `data-number-of-reviews`.
 * - Cada reseña es un `.jdgm-rev` con `data-review-id` y
 *   `data-verified-buyer`; dentro: `.jdgm-rev__rating[data-score]`,
 *   `<time class="jdgm-rev__timestamp" datetime="…">`,
 *   `.jdgm-rev__author`, `.jdgm-rev__title` y `.jdgm-rev__body`.
 *
 * El parser es defensivo: cualquier campo que no encuentre queda en null
 * y una reseña sin nota válida se descarta. El texto se extrae como TEXTO
 * (sin HTML) aunque el widget ya venga saneado de origen.
 */
import type { JudgemeProductReviews, JudgemeReview } from "./types";

const MAX_REVIEWS = 10;

const ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(
    /&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g,
    (match, entity: string) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = parseInt(entity.slice(2), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      if (entity.startsWith("#")) {
        const code = parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return ENTITY_MAP[entity.toLowerCase()] ?? match;
    },
  );
}

/** HTML → texto plano legible (párrafos separados por saltos de línea). */
export function htmlToPlainText(html: string): string {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p\s*>/gi, "\n\n")
    .replace(/<\/div\s*>/gi, "\n");
  const withoutTags = withBreaks.replace(/<[^>]*>/g, "");
  return decodeHtmlEntities(withoutTags)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function attrValue(tag: string, attr: string): string | null {
  const pattern = new RegExp(
    `${attr}\\s*=\\s*(['"])((?:(?!\\1).)*)\\1`,
    "i",
  );
  const match = tag.match(pattern);
  return match ? decodeHtmlEntities(match[2]) : null;
}

/**
 * La respuesta del endpoint de widgets puede ser el HTML directo o un
 * JSON que lo envuelve (p. ej. `{ "widget": "<div …>" }`). Se acepta
 * cualquiera de las dos formas: si es JSON, se busca el primer string
 * que contenga el marcado del widget.
 */
export function extractJudgemeHtml(payload: string): string | null {
  const trimmed = payload.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const found = findWidgetString(parsed, 0);
      if (found) return found;
    } catch {
      return null;
    }
    return null;
  }
  if (trimmed.includes("jdgm-rev-widg")) return trimmed;
  return null;
}

function findWidgetString(value: unknown, depth: number): string | null {
  if (typeof value === "string") {
    return value.includes("jdgm-rev-widg") ? value : null;
  }
  if (depth >= 3 || value === null || typeof value !== "object") return null;
  for (const entry of Object.values(value as Record<string, unknown>)) {
    const found = findWidgetString(entry, depth + 1);
    if (found) return found;
  }
  return null;
}

/** Etiqueta de apertura del elemento raíz del widget (para sus data-*). */
function widgetRootTag(html: string): string | null {
  const classIndex = html.search(/class\s*=\s*(['"])[^'"]*\bjdgm-rev-widg\b(?![-\w])/);
  if (classIndex < 0) return null;
  const tagStart = html.lastIndexOf("<", classIndex);
  const tagEnd = html.indexOf(">", classIndex);
  if (tagStart < 0 || tagEnd < 0) return null;
  return html.slice(tagStart, tagEnd + 1);
}

const REVIEW_ITEM_START =
  /<div[^>]*class\s*=\s*(['"])[^'"]*\bjdgm-rev(?![-\w])[^'"]*\1[^>]*>/g;

function parseReviewChunk(chunk: string, openingTag: string): JudgemeReview | null {
  const scoreRaw = attrValue(chunk, "data-score");
  let rating = scoreRaw ? parseInt(scoreRaw, 10) : NaN;
  if (!Number.isFinite(rating)) {
    // Respaldo: contar las estrellas encendidas del bloque de la nota.
    const ratingAt = chunk.indexOf("jdgm-rev__rating");
    if (ratingAt >= 0) {
      const segment = chunk.slice(ratingAt, ratingAt + 900);
      rating = (segment.match(/jdgm--on/g) ?? []).length;
    }
  }
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return null;

  const verified =
    (attrValue(openingTag, "data-verified-buyer") ?? "").toLowerCase() ===
      "true" || /jdgm-rev__buyer-badge[^>]*>\s*[^<\s]/.test(chunk);

  const timeMatch = chunk.match(
    /<time[^>]*class\s*=\s*(['"])[^'"]*jdgm-rev__timestamp[^'"]*\1[^>]*>/i,
  );
  const createdAt = timeMatch
    ? attrValue(timeMatch[0], "datetime") ??
      attrValue(timeMatch[0], "data-content")
    : null;

  const authorMatch = chunk.match(
    /class\s*=\s*(['"])[^'"]*jdgm-rev__author\1[^>]*>([^<]*)</i,
  );
  const author = authorMatch
    ? decodeHtmlEntities(authorMatch[2]).trim() || null
    : null;

  const titleMatch = chunk.match(
    /class\s*=\s*(['"])[^'"]*jdgm-rev__title\1[^>]*>([\s\S]*?)<\/(?:b|div|span)>/i,
  );
  const title = titleMatch ? htmlToPlainText(titleMatch[2]) || null : null;

  const bodyMatch = chunk.match(
    /class\s*=\s*(['"])[^'"]*jdgm-rev__body\1[^>]*>([\s\S]*?)<\/div>/i,
  );
  const body = bodyMatch ? htmlToPlainText(bodyMatch[2]) || null : null;

  return {
    id: attrValue(openingTag, "data-review-id"),
    rating,
    title,
    body,
    author,
    createdAt,
    verified,
  };
}

export function parseJudgemeWidgetHtml(html: string): JudgemeProductReviews {
  const rootTag = widgetRootTag(html);
  const averageRaw = rootTag ? attrValue(rootTag, "data-average-rating") : null;
  const countRaw = rootTag ? attrValue(rootTag, "data-number-of-reviews") : null;
  const average = averageRaw ? parseFloat(averageRaw) : 0;
  const count = countRaw ? parseInt(countRaw, 10) : 0;

  const reviews: JudgemeReview[] = [];
  if (count > 0) {
    const starts: { index: number; tag: string }[] = [];
    for (const match of html.matchAll(REVIEW_ITEM_START)) {
      starts.push({ index: match.index ?? 0, tag: match[0] });
    }
    for (let i = 0; i < starts.length && reviews.length < MAX_REVIEWS; i++) {
      const start = starts[i].index;
      const end =
        i + 1 < starts.length ? starts[i + 1].index : html.length;
      const review = parseReviewChunk(
        html.slice(start, end),
        starts[i].tag,
      );
      if (review) reviews.push(review);
    }
  }

  return {
    average: Number.isFinite(average) ? average : 0,
    count: Number.isFinite(count) ? count : 0,
    reviews,
  };
}
