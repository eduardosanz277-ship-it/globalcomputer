/**
 * Cruce de fichas técnicas (spec crossing) — capa reutilizable de la
 * «lógica de compra completa» (orden de Jose, 2026-12-05).
 *
 * Todo el razonamiento de sugerencias de la tienda se calcula AQUÍ, en
 * tiempo de petición, parseando las tablas de especificaciones OFICIALES
 * ya cargadas en el catálogo (`products.specifications` /
 * `specifications_en`). No hay datos duplicados ni tablas paralelas: un
 * producto nuevo queda cubierto por el motor en cuanto su ficha oficial
 * está cargada, y un dato que no se puede leer de la ficha NO se inventa:
 * la función devuelve `null` y el producto queda fuera de la sugerencia.
 *
 * Cada extractor devuelve también la fila exacta de la ficha de la que
 * salió el dato (`source`), para que el razonamiento sea auditable.
 */

export type SpecRow = {
  section: string;
  label: string;
  value: string;
};

function stripHtml(cell: string): string {
  return cell
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/** Parsea la tabla HTML de especificaciones a filas (sección, etiqueta, valor). */
export function parseSpecRows(html: string | null | undefined): SpecRow[] {
  if (!html) return [];
  const rows: SpecRow[] = [];
  let section = "";
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let tr: RegExpExecArray | null;
  while ((tr = trRe.exec(html)) !== null) {
    const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    const cells: string[] = [];
    let c: RegExpExecArray | null;
    while ((c = cellRe.exec(tr[1])) !== null) cells.push(stripHtml(c[1]));
    if (cells.length >= 2) {
      const [label, value] = cells;
      if (value === "" && label) {
        section = label;
        continue;
      }
      if (/^(feature|característica|caracteristica)$/i.test(label)) continue;
      rows.push({ section, label, value });
    } else if (cells.length === 1 && cells[0]) {
      section = cells[0];
    }
  }
  return rows;
}

/** Filas combinadas de ambas fichas (EN + ES), sin duplicar etiqueta+valor. */
export function specRowsForProduct(product: {
  specifications?: string | null;
  specifications_en?: string | null;
}): SpecRow[] {
  const seen = new Set<string>();
  const out: SpecRow[] = [];
  for (const html of [product.specifications_en, product.specifications]) {
    for (const row of parseSpecRows(html)) {
      const key = `${row.label}==${row.value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(row);
    }
  }
  return out;
}

export type SpecDatum = { value: number; source: string };

function num(raw: string): number {
  return Number.parseFloat(raw.replace(",", "."));
}

function wattsIn(text: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*W\b/i.exec(text);
  return m ? num(m[1]) : null;
}

/**
 * Consumo PoE máximo de una cámara, leído de su fila Power: se ancla en el
 * segmento «PoE:» de la fila para no confundirlo con el consumo DC.
 */
export function cameraPoeWatts(rows: SpecRow[]): SpecDatum | null {
  for (const row of rows) {
    if (!/power|alimenta/i.test(row.label)) continue;
    const idx = row.value.toLowerCase().lastIndexOf("poe");
    if (idx < 0) continue;
    const w = wattsIn(row.value.slice(idx));
    if (w != null) return { value: w, source: `${row.label} = ${row.value}` };
  }
  return null;
}

/** Consumo máximo (W) de una cámara análoga a 12 VDC, de su fila Power/Consumption. */
export function cameraDcWatts(rows: SpecRow[]): SpecDatum | null {
  for (const row of rows) {
    if (!/power|consum/i.test(row.label)) continue;
    const m =
      /max\.\s*(\d+(?:[.,]\d+)?)\s*W/i.exec(row.value) ??
      /(\d+(?:[.,]\d+)?)\s*W\b/i.exec(row.value);
    if (m) return { value: num(m[1]), source: `${row.label} = ${row.value}` };
  }
  return null;
}

/**
 * Puertos PoE de un grabador con DOBLE verificación contra su ficha:
 * 1) fila explícita «PoE Interface …» de la ficha, o
 * 2) sufijo oficial /NP del modelo confirmado en la ficha (el grupo
 *    «N, RJ-45» aparece en la fila Interface y la ficha declara el
 *    estándar IEEE 802.3 af/at), o
 * 3) grupo único «N, RJ-45» en Interface con estándar 802.3 declarado.
 * Si ninguna vía cierra, devuelve null (nada inventado).
 */
export function recorderPoePorts(
  rows: SpecRow[],
  model: string,
): SpecDatum | null {
  const hasStd = rows.some((r) => /802\.3\s*a[ft]/i.test(r.value));
  const groups: number[] = [];
  for (const row of rows) {
    if (/poe/i.test(row.label) && /interface|quantity|cantidad|puertos/i.test(row.label)) {
      const m = /^\s*(\d+)/.exec(row.value);
      if (m) {
        return {
          value: Number.parseInt(m[1], 10),
          source: `${row.label} = ${row.value}`,
        };
      }
    }
    if (/^(interface|network interface)$/i.test(row.label.trim())) {
      for (const g of row.value.matchAll(/(\d+)\s*,\s*RJ-45/g)) {
        groups.push(Number.parseInt(g[1], 10));
      }
    }
  }
  const suffixMatch = /\/(\d+)P\b/i.exec(model);
  const suffix = suffixMatch ? Number.parseInt(suffixMatch[1], 10) : null;
  if (suffix != null && hasStd && groups.includes(suffix)) {
    return {
      value: suffix,
      source: `Sufijo oficial /${suffix}P confirmado en la ficha (Interface incluye ${suffix}, RJ-45 y estándar 802.3 af/at)`,
    };
  }
  if (hasStd && groups.length === 1 && groups[0] > 1) {
    return {
      value: groups[0],
      source: `Interface = ${groups[0]}, RJ-45 con estándar 802.3 af/at declarado`,
    };
  }
  return null;
}

/** Bahías SATA y capacidad máxima por bahía (TB) de un grabador. */
export function recorderSata(
  rows: SpecRow[],
): { bays: number; maxPerBayTB: number; source: string } | null {
  let bays: number | null = null;
  let cap: number | null = null;
  const srcs: string[] = [];
  for (const row of rows) {
    if (/^sata$/i.test(row.label.trim())) {
      const m = /(\d+)\s*SATA/i.exec(row.value);
      if (m) {
        bays = Number.parseInt(m[1], 10);
        srcs.push(`${row.label} = ${row.value}`);
      }
    }
    if (/capacity|capacidad/i.test(row.label) && /TB/i.test(row.value)) {
      const m = /(\d+(?:[.,]\d+)?)\s*TB/i.exec(row.value);
      if (m) {
        cap = num(m[1]);
        srcs.push(`${row.label} = ${row.value}`);
      }
    }
  }
  if (bays == null || cap == null) return null;
  return { bays, maxPerBayTB: cap, source: srcs.join(" · ") };
}

/** Consumo eléctrico (W) de un grabador según su ficha. */
export function recorderConsumptionW(rows: SpecRow[]): SpecDatum | null {
  for (const row of rows) {
    if (/^power$/i.test(row.label.trim()) && /poe/i.test(row.section)) {
      const w = wattsIn(row.value);
      if (w != null) return { value: w, source: `${row.section} / ${row.label} = ${row.value}` };
    }
  }
  for (const row of rows) {
    if (/consumption|consumo/i.test(row.label)) {
      const w = wattsIn(row.value);
      if (w != null) return { value: w, source: `${row.label} = ${row.value}` };
    }
  }
  return null;
}

export type SwitchPoeInfo = {
  ports: number;
  budgetW: number;
  /** Capacidad por puerto verificada: valor de la ficha o el estándar declarado (at=30 W, af=15.4 W). */
  perPortW: number | null;
  budgetSource: string;
};

/**
 * Datos PoE de un switch candidato. El presupuesto debe venir de UNA sola
 * cifra en la fila Budget (una fila con varias cifras es multi-modelo y se
 * descarta por ambigua). Puertos: del nombre comercial o de la ficha.
 */
export function switchPoeInfo(
  name: string,
  rows: SpecRow[],
): SwitchPoeInfo | null {
  let budget: number | null = null;
  let budgetSource = "";
  let perPort: number | null = null;
  let std: "at" | "af" | null = null;
  for (const row of rows) {
    const lv = `${row.label} = ${row.value}`;
    if (/802\.3a[ft]/.test(row.value) && /standard|estandar|estándar|protocol/i.test(row.label)) {
      std = row.value.includes("802.3at") ? "at" : "af";
    }
    if (/budget|presupuesto/i.test(row.label)) {
      const nums = [...row.value.matchAll(/(\d+(?:[.,]\d+)?)\s*W\b/g)].map((m) => num(m[1]));
      if (nums.length === 1) {
        budget = nums[0];
        budgetSource = lv;
      } else if (nums.length > 1) {
        budget = null;
        budgetSource = `AMBIGUO: ${lv}`;
      }
    }
    const mm = /(\d+(?:[.,]\d+)?)\s*W[^.]*?(?:single port|each port|por puerto)/i.exec(row.value);
    if (mm) perPort = num(mm[1]);
  }
  if (budget == null) {
    for (const row of rows) {
      if (/poe/i.test(row.label) && /power/i.test(row.label) && /budget/i.test(row.value)) {
        const m = /(\d+(?:[.,]\d+)?)\s*W\s*max[^.]*budget|budget[^0-9]*(\d+(?:[.,]\d+)?)\s*W/i.exec(row.value);
        if (m) {
          budget = num(m[1] ?? m[2]);
          budgetSource = `${row.label} = ${row.value}`;
        }
      }
    }
  }
  let ports: number | null = null;
  const nameMatch = /(\d+)\s*[- ]?(?:port|puerto)/i.exec(name);
  if (nameMatch) {
    ports = Number.parseInt(nameMatch[1], 10);
  } else {
    for (const row of rows) {
      if (/poe/i.test(`${row.section} ${row.label}`) && /(\d+)\s*(?:ch|ports|puertos|×|x)/i.test(row.value)) {
        const mm = /(\d+)/.exec(row.value);
        if (mm) {
          ports = Number.parseInt(mm[1], 10);
          break;
        }
      }
    }
  }
  if (ports == null || budget == null) return null;
  const perPortW = perPort ?? (std === "at" ? 30 : std === "af" ? 15.4 : null);
  return { ports, budgetW: budget, perPortW, budgetSource };
}

/** Fuente de poder 12 V para cámaras análogas: canales y amperaje total. */
export function psuInfo(
  rows: SpecRow[],
  descriptionText: string,
): { channels: number; amps: number; volts: 12; source: string } | null {
  const text = `${rows.map((r) => `${r.label} = ${r.value}`).join(" ")} ${descriptionText}`;
  let channels: number | null = null;
  let amps: number | null = null;
  let source = "";
  const m = /DC\s*12\s*V[,]?\s*(\d+(?:[.,]\d+)?)\s*A[,]?\s*(\d+)\s*channels/i.exec(text);
  if (m) {
    amps = num(m[1]);
    channels = Number.parseInt(m[2], 10);
    source = `Output = ${m[0]}`;
  }
  if (channels == null) {
    const mc = /(\d+)\s*(?:channels|canales)/i.exec(text);
    if (mc) channels = Number.parseInt(mc[1], 10);
  }
  if (amps == null) {
    const ma = /12\s*V\w*\s*(?:de|at|:)?\s*(\d+(?:[.,]\d+)?)\s*A\b/i.exec(text);
    if (ma) amps = num(ma[1]);
  }
  if (channels == null || amps == null || !/12\s*V/.test(text)) return null;
  return { channels, amps, volts: 12, source };
}

/** Capacidad útil (W) de un UPS según su ficha («Capacity = 3000VA/1800W»). */
export function upsWatts(rows: SpecRow[]): SpecDatum | null {
  for (const row of rows) {
    if (/capacity|capacidad/i.test(row.label)) {
      const m = /(\d+(?:[.,]\d+)?)\s*VA\s*\/\s*(\d+(?:[.,]\d+)?)\s*W/i.exec(row.value);
      if (m) return { value: num(m[2]), source: `${row.label} = ${row.value}` };
    }
  }
  return null;
}

/**
 * Consumos PoE oficiales de cámaras SIN producto individual en el catálogo
 * (el modelo solo existe dentro de un kit). Única vía admitida: el dato de
 * la página oficial del fabricante, registrado aquí con su fuente. Si un
 * modelo no está en el catálogo ni en esta lista, queda fuera.
 */
export const OFFICIAL_CAMERA_POE_OVERRIDES: Record<
  string,
  { watts: number; source: string }
> = {
  "DS-2CD3387G2-LSU": {
    watts: 6.6,
    source:
      "hikvision.com, página oficial del modelo DS-2CD3387G2-LSU: PoE IEEE 802.3af, max. 6.6 W",
  },
};
