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

// ============================================================================
// ÁRBOL COMPLETO DE LÓGICA (2026-12-05): extractores por etiquetas con
// manejo de ruido. Las fichas mezclan etiquetas («Power», «Alimentación»,
// «Power Supply», «Supply Voltage»…) y valores desplazados; por eso la
// alimentación se lee SOLO de filas cuya etiqueta es de alimentación,
// excluyendo salidas («Power Output»), memoria («Power-off Memory»),
// presupuestos (son salida, no entrada) y radiación (ERP/mW).
// ============================================================================

const POWER_LABEL_RE = /power|alimenta|supply|consum|voltage|voltaje|input|entrada/i;
const POWER_EXCLUDE_LABEL_RE =
  /power-off|power output|power factor|radiated|\berp\b|factor de potencia/i;

function powerTexts(rows: SpecRow[]): string[] {
  return rows
    .filter(
      (r) => POWER_LABEL_RE.test(r.label) && !POWER_EXCLUDE_LABEL_RE.test(r.label),
    )
    .map((r) => `${r.label} = ${r.value}`);
}

export type PowerRequirement = {
  poeStd: "af" | "at" | "bt" | null;
  poeGeneric: boolean;
  dcVolts: number | null;
  acVolts: number | null;
  watts: number | null;
  poeWatts: number | null;
  amps: number | null;
  adapterIncluded: boolean;
  source: string;
};

/**
 * Requerimiento de alimentación de UN dispositivo, leído de su ficha.
 * Devuelve null si la ficha no trae ninguna fila de alimentación usable
 * (el dato no se inventa: el producto queda fuera de los nodos de energía).
 */
export function powerRequirement(
  rows: SpecRow[],
  descriptionText: string,
): PowerRequirement | null {
  const texts = powerTexts(rows);
  if (texts.length === 0) return null;
  const joined = texts.join(" | ");
  const req: PowerRequirement = {
    poeStd: null,
    poeGeneric: false,
    dcVolts: null,
    acVolts: null,
    watts: null,
    poeWatts: null,
    amps: null,
    adapterIncluded: false,
    source: texts[0].slice(0, 110),
  };
  for (const std of ["bt", "at", "af"] as const) {
    if (new RegExp(`802\\.3\\s*${std}`, "i").test(joined)) {
      req.poeStd = std;
      break;
    }
  }
  if (req.poeStd == null && /hi-?poe/i.test(joined)) req.poeStd = "bt";
  if (/\bPoE\b/.test(joined)) req.poeGeneric = true;
  const poeIdx = joined.toLowerCase().lastIndexOf("poe");
  if (poeIdx >= 0) req.poeWatts = wattsIn(joined.slice(poeIdx));
  const dcMatch =
    /(\d+(?:[.,]\d+)?)\s*V\s*(?:DC|VDC|⎓)/.exec(joined) ??
    /(?:DC|VDC)\s*(\d+(?:[.,]\d+)?)\s*V/.exec(joined) ??
    /(\d+(?:[.,]\d+)?)\s*V\s*,\s*(\d+(?:[.,]\d+)?)\s*A\b/.exec(joined);
  if (dcMatch) {
    req.dcVolts = num(dcMatch[1]);
    if (dcMatch[2]) req.amps = num(dcMatch[2]);
  }
  const acMatch = /(\d+(?:[.,]\d+)?)\s*V\s*AC|AC\s*(\d+(?:[.,]\d+)?)\s*V/.exec(joined);
  if (acMatch) req.acVolts = num(acMatch[1] ?? acMatch[2]);
  const wattsMatch =
    /max\.?\s*(\d+(?:[.,]\d+)?)\s*W/i.exec(joined) ??
    /[≤<]\s*(\d+(?:[.,]\d+)?)\s*W/.exec(joined) ??
    /(\d+(?:[.,]\d+)?)\s*W\b/.exec(joined);
  if (wattsMatch) req.watts = num(wattsMatch[1]);
  if (req.amps == null) {
    const a = /(\d+(?:[.,]\d+)?)\s*A\b/.exec(joined);
    if (a) req.amps = num(a[1]);
  }
  const full = `${joined} ${descriptionText}`;
  req.adapterIncluded =
    /(adaptador|adapter).{0,40}(inclu|includ)|(incluye|includes).{0,25}(adaptador|adapter|fuente de poder|power supply)/i.test(
      full,
    );
  return req;
}

/** Consumo (W) de un equipo genérico, de sus filas de consumo. */
export function deviceConsumptionW(rows: SpecRow[]): SpecDatum | null {
  for (const row of rows) {
    if (/consumption|consumo/i.test(row.label)) {
      const w = wattsIn(row.value);
      if (w != null) return { value: w, source: `${row.label} = ${row.value}` };
    }
  }
  return null;
}

/**
 * Salida verificada de un inyector PoE: watts de salida declarados en su
 * ficha o descripción (fila «PoE Power Output», «PoE Power Budget» o el
 * estándar 802.3 con su wattaje). Un inyector pasivo de 24 V sin estándar
 * 802.3 queda FUERA (alimentaría mal un equipo estándar).
 */
export function injectorInfo(
  rows: SpecRow[],
  descriptionText: string,
): { outW: number; source: string } | null {
  const text = `${rows.map((r) => `${r.label} = ${r.value}`).join(" ")} ${descriptionText}`;
  if (!/802\.3/.test(text) && /24\s*V\s*PoE|PoE[^.]{0,20}24\s*V/i.test(text)) {
    return null;
  }
  let m = /PoE Power Output[^=]*=\s*[^;|]*?(\d+(?:[.,]\d+)?)\s*watts/i.exec(text);
  if (m) return { outW: num(m[1]), source: m[0] };
  m = /PoE Power Budget\s*=\s*(\d+(?:[.,]\d+)?)\s*W/i.exec(text);
  if (m) return { outW: num(m[1]), source: m[0] };
  m = /802\.3\s*(af|at|bt)[^.;]{0,50}?(\d+(?:[.,]\d+)?)\s*W/i.exec(text);
  if (m) return { outW: num(m[2]), source: m[0] };
  if (/802\.3\s*at/i.test(text)) return { outW: 30, source: "802.3at declarado" };
  if (/802\.3\s*af/i.test(text)) return { outW: 15.4, source: "802.3af declarado" };
  return null;
}

export type PsuOutput = {
  volts: number;
  kind: "DC" | "AC";
  amps: number;
  channels: number | null;
};

/**
 * Salidas verificadas de una fuente de poder (voltaje + tipo + amperaje),
 * desde su ficha y descripción: pares de etiquetas Output Voltage/Current
 * (HKKD, PowerLine) y patrones V+A en el texto. Sin par V+A cerrable, la
 * fuente queda fuera del pool (no se presume su amperaje).
 */
export function psuOutputs(rows: SpecRow[], descriptionText: string): PsuOutput[] {
  const text = `${rows.map((r) => `${r.label} = ${r.value}`).join(" ")} ${descriptionText}`;
  const outs: { volts: number; kind: "DC" | "AC"; amps: number }[] = [];
  let volt: number | null = null;
  let kind: "DC" | "AC" | null = null;
  let ampsLbl: number | null = null;
  for (const r of rows) {
    if (/output voltage/i.test(r.label)) {
      const mv = /AC\s*(\d+(?:[.,]\d+)?)\s*V/.exec(r.value);
      if (mv) {
        volt = num(mv[1]);
        kind = "AC";
      } else {
        const md = /(\d+(?:[.,]\d+)?)\s*V\s*(DC)?/.exec(r.value);
        if (md && kind == null) {
          volt = num(md[1]);
          kind = "DC";
        }
      }
    }
    if (/output current/i.test(r.label)) {
      const ma = /(\d+(?:[.,]\d+)?)\s*A\b/.exec(r.value);
      if (ma) ampsLbl = num(ma[1]);
    }
  }
  if (volt != null && ampsLbl != null) {
    outs.push({ volts: volt, kind: kind ?? "DC", amps: ampsLbl });
  }
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*V\s*DC[^.;|]{0,30}?(\d+(?:[.,]\d+)?)\s*A\b/gi)) {
    outs.push({ volts: num(m[1]), kind: "DC", amps: num(m[2]) });
  }
  for (const m of text.matchAll(/DC\s*(\d+(?:[.,]\d+)?)\s*V[,]?\s*(\d+(?:[.,]\d+)?)\s*A\b/gi)) {
    outs.push({ volts: num(m[1]), kind: "DC", amps: num(m[2]) });
  }
  for (const m of text.matchAll(/(\d+)\s*V[^.;|]{0,25}?(\d{3,5})\s*mA/g)) {
    outs.push({ volts: num(m[1]), kind: "DC", amps: num(m[2]) / 1000 });
  }
  for (const m of text.matchAll(/(\d+)\s*DC\s*(\d+(?:[.,]\d+)?)\s*Amp/gi)) {
    outs.push({ volts: num(m[1]), kind: "DC", amps: num(m[2]) });
  }
  if (!outs.some((o) => o.volts === 12 && o.kind === "DC")) {
    if (/12\s*V\s*DC|DC\s*12\s*V|12VDC/i.test(text)) {
      for (const r of rows) {
        if (/output|current|corriente|salida/i.test(r.label)) {
          const m2 = /(\d+(?:[.,]\d+)?)\s*A(?:mp)?\b/.exec(r.value);
          if (m2) {
            outs.push({ volts: 12, kind: "DC", amps: num(m2[1]) });
            break;
          }
        }
      }
    }
  }
  const chMatch =
    /(\d+)\s*(?:channels|canales)/i.exec(text) ?? /(\d+)-[Cc]hannel/.exec(text);
  const channels = chMatch ? Number.parseInt(chMatch[1], 10) : null;
  const best = new Map<string, PsuOutput>();
  for (const o of outs) {
    const key = `${o.volts}|${o.kind}`;
    const prev = best.get(key);
    if (!prev || o.amps > prev.amps) best.set(key, { ...o, channels });
  }
  return [...best.values()];
}

/** Protocolos de lector que una ficha declara (Wiegand / RS-485 / OSDP). */
export function readerProtocols(rows: SpecRow[]): string[] {
  const text = rows.map((r) => `${r.label} = ${r.value}`).join(" ");
  const out: string[] = [];
  if (/wiegand/i.test(text)) out.push("Wiegand");
  if (/rs-?485/i.test(text)) out.push("RS-485");
  if (/osdp/i.test(text)) out.push("OSDP");
  return out;
}

/** Frecuencias de credencial declaradas (ficha o descripción). */
export function cardFrequencies(rows: SpecRow[], descriptionText: string): string[] {
  const text = `${rows.map((r) => `${r.label} = ${r.value}`).join(" ")} ${descriptionText}`;
  const out: string[] = [];
  if (/125\s*kHz/i.test(text)) out.push("125 kHz");
  if (/13[.,]56\s*MHz/i.test(text)) out.push("13.56 MHz");
  if (/\bUHF\b/.test(text)) out.push("UHF");
  return out;
}

/** Voltajes de operación de una cerradura y su consumo a 12 V, de su ficha/descripción. */
export function lockPower(
  rows: SpecRow[],
  descriptionText: string,
): { volts: number[]; amps12: number | null } {
  const text = `${rows.map((r) => `${r.label} = ${r.value}`).join(" ")} ${descriptionText}`;
  const volts: number[] = [];
  if (/12\s*V\s*DC|12VDC|DC\s*12\s*V/i.test(text)) volts.push(12);
  if (/24\s*V\s*DC|24VDC/i.test(text)) volts.push(24);
  let amps12: number | null = null;
  const mMa = /12\s*V\s*\/\s*(\d+)\s*mA/i.exec(text);
  if (mMa) amps12 = num(mMa[1]) / 1000;
  if (amps12 == null) {
    const mA = /12\s*V[^.;]{0,25}?(\d+(?:[.,]\d+)?)\s*A\b/i.exec(text);
    if (mA) amps12 = num(mA[1]);
  }
  return { volts, amps12 };
}

/** Protocolo inalámbrico CON NOMBRE de una línea de alarma (la frecuencia sola no cruza). */
export function alarmProtocol(
  rows: SpecRow[],
  descriptionText: string,
): "Jeweller" | "Tri-X" | null {
  const text = `${rows.map((r) => `${r.label} = ${r.value}`).join(" ")} ${descriptionText}`;
  if (/jeweller/i.test(text)) return "Jeweller";
  if (/tri-x/i.test(text)) return "Tri-X";
  return null;
}

/** Frecuencias de radio CAME declaradas en la fila «Radio signal frequency». */
export function radioFrequencies(rows: SpecRow[]): number[] {
  const out = new Set<number>();
  for (const r of rows) {
    if (!/radio signal frequency/i.test(r.label)) continue;
    for (const m of r.value.replace(",", ".").matchAll(/(\d+(?:\.\d+)?)/g)) {
      const v = Number.parseFloat(m[1]);
      if (v >= 400 && v <= 450) out.add(433.92);
      if (v >= 860 && v <= 875) out.add(868);
    }
  }
  return [...out];
}

function anyRow(rows: SpecRow[], re: RegExp): boolean {
  return rows.some((r) => re.test(`${r.label} ${r.value}`));
}

/** La ficha declara que la batería de respaldo se compra aparte (no «Support» a secas ni interna). */
export function backupBatteryRequired(rows: SpecRow[]): boolean {
  return rows.some(
    (r) =>
      /backup battery|bater[ií]a de respaldo/i.test(r.label) &&
      /required|capacity/i.test(r.value),
  );
}

/** La base de acceso declara control de cerradura (conteo, interfaz o relé de cerradura). */
export function lockControlDocumented(rows: SpecRow[]): boolean {
  return anyRow(
    rows,
    /lock control|door lock|lock relay|lock output|door relay|salida.{0,10}cerradura|1\s*CH lock/i,
  );
}

/** La base declara entrada de botón de salida en su interfaz. */
export function exitButtonInputDocumented(rows: SpecRow[]): boolean {
  return anyRow(rows, /exit button|bot[oó]n de salida/i);
}

/** La base declara interfaz para lectores externos (no un lector integrado). */
export function readerInterfaceDocumented(rows: SpecRow[]): boolean {
  return anyRow(rows, /accessible card reader|wiegand interface|wiegand input/i);
}

/** La estación de puerta documenta salida de relé para cerradura. */
export function relayOutputDocumented(rows: SpecRow[]): boolean {
  return anyRow(rows, /relays?\s*out|relé|relay|lock output|salida.{0,15}cerradura/i);
}

/** La ficha declara el bus CXN de CAME. */
export function declaresCxn(rows: SpecRow[]): boolean {
  return anyRow(rows, /CXN/);
}
