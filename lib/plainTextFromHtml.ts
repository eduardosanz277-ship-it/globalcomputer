/**
 * Convierte fragmentos HTML en texto plano para previews (cards, listados).
 * Elimina etiquetas y colapsa espacios en blanco.
 */
/**
 * Decodifica las entidades HTML habituales de las fichas de proveedor
 * (&quot;, &amp;, &#39;, &nbsp;…). Sin esto, las meta descriptions y las
 * vistas previas mostraban el código de la entidad en vez del carácter.
 */
export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, code: string) =>
      String.fromCharCode(Number(code)),
    )
    .replace(/&amp;/gi, "&");
}

export function plainTextFromHtml(html: string | null | undefined): string {
  if (!html?.trim()) return "";
  const withoutTags = html.replace(/<[^>]*>/g, " ");
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, " ").trim();
}

/** HTML del editor vacío (`<p></p>`, `&nbsp;`, etc.) no cuenta como contenido. */
export function hasPublishedRichHtml(html: string | null | undefined): boolean {
  const text = plainTextFromHtml(html)
    .replace(/&nbsp;/gi, " ")
    .replace(/\u00a0/g, " ")
    .trim();
  return text.length > 0;
}

export function resolveLocalizedRichHtml(
  locale: string,
  esValue: string | null | undefined,
  enValue: string | null | undefined,
): string | null {
  if (locale === "en" && hasPublishedRichHtml(enValue)) {
    return String(enValue).trim();
  }
  if (hasPublishedRichHtml(esValue)) {
    return String(esValue).trim();
  }
  return null;
}
