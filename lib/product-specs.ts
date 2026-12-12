/**
 * Lectura de la tabla de especificaciones de un producto.
 *
 * La ficha técnica se guarda como HTML (tabla etiqueta/valor de la hoja
 * oficial). Esta función extrae SOLO las parejas reales de esa tabla: la
 * fila de encabezado y las filas de sección (valor vacío) se saltan. No
 * se inventa ni se resume nada: es el dato oficial tal como está
 * cargado. La usan el bloque de destacadas de la ficha y el comparador.
 */
export type SpecificationRow = { label: string; value: string };

function specCellText(fragment: string): string {
  return fragment
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseSpecificationRows(
  html: string | null | undefined,
): SpecificationRow[] {
  if (!html) return [];
  const rows: SpecificationRow[] = [];
  const rowPattern = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowPattern.exec(html)) !== null) {
    const cells = Array.from(
      rowMatch[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi),
      (m) => specCellText(m[1]),
    );
    if (cells.length < 2) continue;
    const [label, value] = cells;
    if (!label || !value) continue;
    if (/^(feature|característica)$/i.test(label)) continue;
    if (/^(specification|especificación)$/i.test(value)) continue;
    rows.push({ label, value });
  }
  return rows;
}
