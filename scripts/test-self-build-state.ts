/**
 * Pruebas por ejecución de la vía «Ya sé lo que necesito»:
 * borrador persistente, total, aviso de compatibilidad, composición
 * del lead (valores completos) en ES y EN, hoja/compartir, y el
 * parser del historial («Mis presupuestos solicitados»).
 *
 * Correr: node --import /tmp/wiztest/register.mjs scripts/test-self-build-state.ts
 */
import {
  SELF_BUILD_DISK_OPTIONS,
  SELF_BUILD_STEP_SEARCH,
  buildSelfBuildSteps,
  composeSelfBuildLead,
  composeSelfBuildShareText,
  createEmptySelfBuildDraft,
  diskLineName,
  diskOptionPrice,
  filterProductsForStep,
  isSelfBuildLeadSubject,
  looksLikeReference,
  parseSelfBuildDraft,
  parseSelfBuildLeadMessage,
  quoteSheetRows,
  selfBuildCapacityWarning,
  selfBuildCameraProgress,
  selfBuildDisksTotal,
  selfBuildGrandTotal,
  selfBuildLeadService,
  selfBuildTotal,
  serializeSelfBuildDraft,
  similarChannelDifference,
  type SelfBuildDiskLine,
  type SelfBuildItem,
} from "@/components/services/self-build";

let failures = 0;
function check(label: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`  ok  ${label}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const cam: SelfBuildItem = {
  productId: "p-cam",
  sku: "DS-2CD2143G0-I",
  name: "Cámara domo IP 4MP",
  brand: "Hikvision",
  family: "camaras",
  unitPrice: 129.99,
  qty: 4,
  imageUrl: null,
  channels: null,
};
const nvr: SelfBuildItem = {
  productId: "p-nvr",
  sku: "DS-7608NI-K2",
  name: "NVR 8 canales",
  brand: "Hikvision",
  family: "grabadores",
  unitPrice: 219.5,
  qty: 1,
  imageUrl: null,
  channels: 8,
  variantSku: "DS-7608NI-K2-1TB",
  variantOptions: { hardDrive: "1TB" },
};
const similarCam: SelfBuildItem = {
  productId: "p-sim",
  sku: "DS-2CD1143G0-I",
  name: "Cámara domo IP 4MP (red)",
  brand: "Hikvision",
  family: "camaras",
  unitPrice: 119.0,
  qty: 2,
  imageUrl: null,
  channels: null,
  similarTo: "DS-2CD2143G2-I",
};
const items = [cam, nvr, similarCam];

/* ------------------------------ Borrador ------------------------------ */
console.log("== Borrador persistente ==");
const draft = createEmptySelfBuildDraft();
draft.items = items;
draft.gatePassed = true;
draft.name = "Juan Pérez";
draft.city = "Miami";
draft.propertyType = "comercial";
const restored = parseSelfBuildDraft(serializeSelfBuildDraft(draft));
check("ida y vuelta conserva los ítems", restored?.items.length === 3);
check(
  "ida y vuelta conserva puerta y datos",
  restored?.gatePassed === true &&
    restored?.name === "Juan Pérez" &&
    restored?.city === "Miami" &&
    restored?.propertyType === "comercial",
);
check(
  "la versión similar sobrevive al borrador",
  restored?.items[2]?.similarTo === "DS-2CD2143G2-I",
);
check(
  "la variante por defecto sobrevive al borrador",
  restored?.items[1]?.variantSku === "DS-7608NI-K2-1TB" &&
    restored?.items[1]?.variantOptions?.hardDrive === "1TB",
);
const corrupt = JSON.stringify({
  items: [
    items[0],
    { productId: "", sku: "X" },
    "basura",
    { ...items[1], qty: 500 },
  ],
  gatePassed: true,
});
const restoredCorrupt = parseSelfBuildDraft(corrupt);
check(
  "un ítem corrupto no tira el resto",
  restoredCorrupt?.items.length === 2,
  `items=${restoredCorrupt?.items.length}`,
);
check(
  "la cantidad se acota a 99",
  restoredCorrupt?.items[1]?.qty === 99,
);
check("borrador nulo → null", parseSelfBuildDraft(null) === null);
check("borrador basura → null", parseSelfBuildDraft("{nope") === null);

/* --------------------------- Total y capacidad --------------------------- */
console.log("== Total y compatibilidad ==");
const expectedTotal = 129.99 * 4 + 219.5 + 119 * 2;
check(
  "total en vivo = suma cantidades × precio público",
  Math.abs(selfBuildTotal(items) - expectedTotal) < 0.001,
  `total=${selfBuildTotal(items)} esperado=${expectedTotal}`,
);
const tenCams = [{ ...cam, qty: 10 }, nvr];
const warning = selfBuildCapacityWarning(tenCams);
check(
  "10 cámaras con NVR de 8 → aviso (10 > 8)",
  warning?.cameras === 10 && warning?.capacity === 8,
);
check(
  "4 cámaras con NVR de 8 → sin aviso",
  selfBuildCapacityWarning([cam, nvr]) === null,
);
check(
  "grabador sin canales documentados → sin aviso (no inventar)",
  selfBuildCapacityWarning([
    { ...cam, qty: 10 },
    { ...nvr, channels: null },
  ]) === null,
);
check(
  "los kits no cuentan como cámaras sueltas",
  selfBuildCapacityWarning([
    { ...cam, family: "kits" as const, qty: 10 },
    nvr,
  ]) === null,
);

/* ------------------------------ Búsqueda ------------------------------ */
console.log("== Referencias ==");
check("DS-2CD2143G0-I parece referencia", looksLikeReference("DS-2CD2143G0-I"));
check("HUB2PLUS parece referencia", looksLikeReference("HUB2PLUS"));
check("'cámara domo' no parece referencia", !looksLikeReference("cámara domo"));
check("'DS-2' es demasiado corta", !looksLikeReference("DS-2"));
const diff = similarChannelDifference({ channels: 16 }, { channels: 8 });
check(
  "diferencia de canales 16 vs 8 derivable",
  diff?.wantedChannels === 16 && diff?.similarChannels === 8,
);
check(
  "sin canales en la buscada → sin diferencia inventada",
  similarChannelDifference({ channels: null }, { channels: 8 }) === null,
);

/* ------------------------------ Lead ES/EN ------------------------------ */
console.log("== Composición del lead ==");
const leadInput = {
  items,
  propertyType: "comercial" as const,
  city: "Miami",
  customerMessage: "Es para una nave",
};
for (const locale of ["es", "en"] as const) {
  const lead = composeSelfBuildLead(leadInput, locale);
  const body = lead.message;
  check(
    `[${locale}] asunto distinguible de la vía`,
    isSelfBuildLeadSubject(lead.subject),
    lead.subject,
  );
  check(
    `[${locale}] línea de la cámara con SKU, cantidad, unitario y subtotal`,
    body.includes("DS-2CD2143G0-I") &&
      body.includes("× 4") &&
      body.includes("$129.99") &&
      body.includes("$519.96"),
    body.split("\n").find((l) => l.includes("DS-2CD2143G0-I")),
  );
  check(
    `[${locale}] línea del NVR con su configuración por defecto`,
    body.includes("DS-7608NI-K2") && body.includes("DS-7608NI-K2-1TB"),
  );
  check(
    `[${locale}] total de equipos correcto al final`,
    body.includes(
      locale === "es"
        ? `Total de equipos: $977.46`
        : `Equipment total: $977.46`,
    ),
    body.split("\n").find((l) => l.includes("977")),
  );
  check(
    `[${locale}] la similar va marcada con la referencia pedida`,
    locale === "es"
      ? body.includes(
          "VERSIÓN SIMILAR ofrecida: el cliente pidió la referencia DS-2CD2143G2-I",
        )
      : body.includes(
          "SIMILAR VERSION offered: the customer asked for reference DS-2CD2143G2-I",
        ),
  );
  check(
    `[${locale}] la instalación queda pendiente, fuera del total`,
    locale === "es"
      ? body.includes("Instalación: pendiente de cotización")
      : body.includes("Installation: pending quote"),
  );
  check(
    `[${locale}] ciudad y mensaje del cliente viajan en el lead`,
    body.includes("Miami") && body.includes("Es para una nave"),
  );
  check(
    `[${locale}] total devuelto = total en vivo`,
    Math.abs(lead.total - selfBuildTotal(items)) < 0.001,
  );

  // El historial lee de vuelta EXACTAMENTE lo que se guardó.
  const parsed = parseSelfBuildLeadMessage(body);
  check(
    `[${locale}] parser del historial: 3 ítems con cantidades exactas`,
    parsed.items.length === 3 &&
      parsed.items[0]?.qty === 4 &&
      parsed.items[1]?.qty === 1 &&
      parsed.items[2]?.qty === 2,
    JSON.stringify(parsed.items.map((i) => i.qty)),
  );
  check(
    `[${locale}] parser del historial: subtotales y total`,
    parsed.items[0]?.subtotal === 519.96 && parsed.total === 977.46,
    `total=${parsed.total}`,
  );
  check(
    `[${locale}] parser del historial: la similar conserva su referencia`,
    parsed.items[2]?.similarTo === "DS-2CD2143G2-I",
  );
  check(
    `[${locale}] parser del historial: sin referencia faltante en modo normal`,
    parsed.missingReference === null,
  );
}
check(
  "servicio del lead: lista mixta cámaras → camaras",
  selfBuildLeadService(items) === "camaras",
);
check(
  "servicio del lead: solo alarmas → alarmas",
  selfBuildLeadService([{ ...cam, family: "alarmas" }]) === "alarmas",
);
check(
  "servicio del lead: mezcla cámaras+alarmas → otro",
  selfBuildLeadService([cam, { ...cam, family: "alarmas" }]) === "otro",
);

/* --------------------- Lead de referencia no encontrada --------------------- */
console.log("== Lead «no lo encuentro» ==");
for (const locale of ["es", "en"] as const) {
  const lead = composeSelfBuildLead(
    {
      items: [],
      propertyType: "residencial",
      city: "Hialeah",
      customerMessage: "",
      missingReference: "IPC-HFW9999X",
    },
    locale,
  );
  check(
    `[${locale}] el lead lleva la referencia escrita por el cliente`,
    lead.message.includes("IPC-HFW9999X"),
  );
  const parsed = parseSelfBuildLeadMessage(lead.message);
  check(
    `[${locale}] el historial recupera la referencia pedida`,
    parsed.missingReference === "IPC-HFW9999X" &&
      parsed.items.length === 0 &&
      parsed.total === null,
  );
}

/* --------------------------- Hoja y WhatsApp --------------------------- */
console.log("== Hoja de cotización y compartir ==");
const rows = quoteSheetRows(items);
check(
  "filas de la hoja: 3 con subtotales correctos",
  rows.length === 3 && rows[0]?.subtotal === 519.96 && rows[2]?.subtotal === 238,
);
check(
  "la hoja marca la similar con su referencia pedida",
  rows[2]?.similarTo === "DS-2CD2143G2-I",
);
for (const locale of ["es", "en"] as const) {
  const text = composeSelfBuildShareText(items, locale);
  check(
    `[${locale}] WhatsApp lleva cantidades y total`,
    text.includes("× 4") && text.includes("$977.46"),
  );
  check(
    `[${locale}] WhatsApp marca la similar y separa la instalación`,
    text.includes("DS-2CD2143G2-I") &&
      (locale === "es"
        ? text.includes("La instalación se cotiza por separado.")
        : text.includes("Installation is quoted separately.")),
  );
}

/* --------------------- Discos por capacidad (tabla de Jose) --------------------- */
console.log("== Discos duros por capacidad ==");
const expectedTable: Array<[number, number]> = [
  [1, 105],
  [2, 120],
  [4, 220],
  [8, 440],
  [10, 540],
  [12, 620],
  [16, 720],
];
check(
  "la tabla es exactamente la de Jose (22:21, sin 3 ni 6 TB)",
  SELF_BUILD_DISK_OPTIONS.length === 7 &&
    expectedTable.every(([tb, price]) => diskOptionPrice(tb) === price) &&
    diskOptionPrice(3) === null &&
    diskOptionPrice(6) === null,
  JSON.stringify(SELF_BUILD_DISK_OPTIONS),
);
const diskLines: SelfBuildDiskLine[] = [
  { tb: 4, qty: 2 },
  { tb: 8, qty: 1 },
];
check(
  "total de discos = 2×$220 + 1×$440 = $880",
  selfBuildDisksTotal(diskLines) === 880,
);
check(
  "gran total = productos + discos",
  Math.abs(selfBuildGrandTotal(items, diskLines) - (977.46 + 880)) < 0.001,
);
const diskDraft = createEmptySelfBuildDraft();
diskDraft.disks = diskLines;
const restoredDisks = parseSelfBuildDraft(serializeSelfBuildDraft(diskDraft));
check(
  "los discos sobreviven al borrador",
  restoredDisks?.disks.length === 2 && restoredDisks?.disks[0]?.tb === 4,
);
const badDisks = parseSelfBuildDraft(
  JSON.stringify({
    items: [],
    disks: [
      { tb: 3, qty: 1 },
      { tb: 6, qty: 1 },
      { tb: 4, qty: 1 },
      { tb: 4, qty: 5 },
    ],
  }),
);
check(
  "capacidades fuera de tabla (3/6 TB) se descartan y no se duplican",
  badDisks?.disks.length === 1 && badDisks?.disks[0]?.qty === 1,
  JSON.stringify(badDisks?.disks),
);
for (const locale of ["es", "en"] as const) {
  const lead = composeSelfBuildLead(
    { ...leadInput, disks: diskLines },
    locale,
  );
  check(
    `[${locale}] el lead lleva el disco por capacidad, sin SKU ni marca`,
    locale === "es"
      ? lead.message.includes(
          "Disco duro para videovigilancia de 4 TB × 2 · $220.00 c/u · Subtotal $440.00",
        ) &&
          lead.message.includes(
            "Disco duro para videovigilancia de 8 TB × 1 · $440.00 c/u · Subtotal $440.00",
          )
      : lead.message.includes(
          "4 TB surveillance hard drive × 2 · $220.00 each · Subtotal $440.00",
        ) &&
          lead.message.includes(
            "8 TB surveillance hard drive × 1 · $440.00 each · Subtotal $440.00",
          ),
    lead.message.split("\n").filter((l) => l.includes("TB")).join(" | "),
  );
  check(
    `[${locale}] el total del lead incluye los discos ($1,857.46)`,
    Math.abs(lead.total - 1857.46) < 0.001 &&
      lead.message.includes(
        locale === "es" ? "Total de equipos: $1,857.46" : "Equipment total: $1,857.46",
      ),
    `total=${lead.total}`,
  );
  const parsed = parseSelfBuildLeadMessage(lead.message);
  const parsedDisks = parsed.items.filter((i) => i.diskTb !== undefined);
  check(
    `[${locale}] el historial recupera los discos sin SKU`,
    parsedDisks.length === 2 &&
      parsedDisks[0]?.diskTb === 4 &&
      parsedDisks[0]?.sku === "" &&
      parsedDisks[0]?.qty === 2 &&
      parsedDisks[1]?.diskTb === 8 &&
      parsed.total === 1857.46,
    JSON.stringify(parsedDisks),
  );
  const share = composeSelfBuildShareText(items, locale, diskLines);
  check(
    `[${locale}] WhatsApp lleva el disco y el gran total`,
    share.includes(diskLineName(4, locale)) && share.includes("$1,857.46"),
  );
}
const sheetRows = quoteSheetRows(items, diskLines, "es");
check(
  "la hoja incluye el disco sin SKU con su precio de tabla",
  sheetRows.length === 5 &&
    sheetRows[4]?.sku === "" &&
    sheetRows[4]?.name === "Disco duro para videovigilancia de 8 TB" &&
    sheetRows[4]?.unitPrice === 440,
);
check(
  "servicio del lead: solo discos → camaras",
  selfBuildLeadService([], diskLines) === "camaras",
);

/* --------------------- Flujo guiado por pasos (reconstrucción) --------------------- */
console.log("== Flujo guiado por pasos ==");
check(
  "sin sistemas: lugar, sistemas, resumen (3 pasos)",
  JSON.stringify(buildSelfBuildSteps([])) ===
    JSON.stringify(["place", "systems", "summary"]),
);
check(
  "solo cámaras: la secuencia completa de Jose en orden",
  JSON.stringify(buildSelfBuildSteps(["camaras"])) ===
    JSON.stringify([
      "place",
      "systems",
      "cam-count",
      "cam-pick",
      "cam-recorder",
      "cam-storage",
      "cam-accessories",
      "summary",
    ]),
);
check(
  "solo alarmas: un paso de componentes, sin pasos inventados",
  JSON.stringify(buildSelfBuildSteps(["alarmas"])) ===
    JSON.stringify(["place", "systems", "alarm-pick", "summary"]),
);
check(
  "solo acceso: un paso de equipos",
  JSON.stringify(buildSelfBuildSteps(["acceso"])) ===
    JSON.stringify(["place", "systems", "access-pick", "summary"]),
);
check(
  "los tres sistemas: cámaras, alarmas, acceso, en ese orden aunque se marquen al revés",
  JSON.stringify(buildSelfBuildSteps(["acceso", "alarmas", "camaras"])) ===
    JSON.stringify([
      "place",
      "systems",
      "cam-count",
      "cam-pick",
      "cam-recorder",
      "cam-storage",
      "cam-accessories",
      "alarm-pick",
      "access-pick",
      "summary",
    ]),
);
check(
  "ámbitos de búsqueda por paso: cámaras/grabadores en su ámbito, accesorios en todo",
  SELF_BUILD_STEP_SEARCH["cam-pick"].scope === "camaras" &&
    SELF_BUILD_STEP_SEARCH["cam-recorder"].scope === "camaras" &&
    SELF_BUILD_STEP_SEARCH["cam-accessories"].scope === "all" &&
    SELF_BUILD_STEP_SEARCH["alarm-pick"].scope === "alarmas" &&
    SELF_BUILD_STEP_SEARCH["access-pick"].scope === "acceso",
);

const mkProduct = (
  family: SelfBuildItem["family"],
  sku: string,
): import("@/modules/catalog/build-system.service").BuildSystemProduct => ({
  id: `id-${sku}`,
  sku,
  name: `Producto ${sku}`,
  brand: "Marca",
  family,
  price: 100,
  stock: 5,
  imageUrl: null,
  slug: sku.toLowerCase(),
  channels: null,
  hasVariants: false,
  defaultVariant: null,
});
const mixedResults = [
  mkProduct("camaras", "CAM-1"),
  mkProduct("kits", "KIT-1"),
  mkProduct("grabadores", "NVR-1"),
  mkProduct("accesorios", "ACC-1"),
  mkProduct("alarmas", "ALM-1"),
];
check(
  "el paso de cámaras solo deja cámaras y kits (nada de grabadores)",
  filterProductsForStep(mixedResults, "cam-pick")
    .map((p) => p.sku)
    .join(",") === "CAM-1,KIT-1",
);
check(
  "el paso de grabador solo deja grabadores",
  filterProductsForStep(mixedResults, "cam-recorder")
    .map((p) => p.sku)
    .join(",") === "NVR-1",
);
check(
  "el paso de accesorios solo deja accesorios",
  filterProductsForStep(mixedResults, "cam-accessories")
    .map((p) => p.sku)
    .join(",") === "ACC-1",
);
check(
  "el paso de alarmas solo deja alarmas",
  filterProductsForStep(mixedResults, "alarm-pick")
    .map((p) => p.sku)
    .join(",") === "ALM-1",
);

/* Contador de cámaras contra la cantidad declarada */
check(
  "contador: suma las cantidades de la familia cámaras (4 + 2 = 6 de 6)",
  (() => {
    const p = selfBuildCameraProgress(items, 6);
    return p.chosen === 6 && p.declared === 6;
  })(),
);
check(
  "contador: los kits NO cuentan como cámaras elegidas",
  selfBuildCameraProgress(
    [{ ...cam, family: "kits" as const, qty: 3 }],
    6,
  ).chosen === 0,
);
check(
  "contador: sin cantidad declarada (null o 0) no hay meta, solo el conteo",
  selfBuildCameraProgress(items, null).declared === null &&
    selfBuildCameraProgress(items, 0).declared === null &&
    selfBuildCameraProgress(items, null).chosen === 6,
);

/* El borrador nuevo: paso, sistemas y campos del flujo sobreviven */
const flowDraft = createEmptySelfBuildDraft();
flowDraft.stepIndex = 3;
flowDraft.placeChosen = true;
flowDraft.systems = ["camaras", "alarmas"];
flowDraft.cameraCount = 6;
flowDraft.cameraCountSkipped = false;
flowDraft.storageChoice = "have";
const restoredFlow = parseSelfBuildDraft(serializeSelfBuildDraft(flowDraft));
check(
  "borrador del flujo: paso, sistemas y campos nuevos ida y vuelta",
  restoredFlow?.stepIndex === 3 &&
    restoredFlow?.placeChosen === true &&
    restoredFlow?.systems.join(",") === "camaras,alarmas" &&
    restoredFlow?.cameraCount === 6 &&
    restoredFlow?.storageChoice === "have",
  JSON.stringify(restoredFlow),
);
const legacyDraft = parseSelfBuildDraft(
  JSON.stringify({ items: [], gatePassed: true }),
);
check(
  "borrador viejo (sin campos del flujo) se lee con valores seguros",
  legacyDraft !== null &&
    legacyDraft.stepIndex === 0 &&
    legacyDraft.systems.length === 0 &&
    legacyDraft.cameraCount === null &&
    legacyDraft.storageChoice === null,
);
const badFlow = parseSelfBuildDraft(
  JSON.stringify({
    items: [],
    stepIndex: 500,
    systems: ["camaras", "audio", "alarmas"],
    cameraCount: 250,
    storageChoice: "quizas",
  }),
);
check(
  "borrador del flujo corrupto se sanea (paso acotado, audio fuera, cantidad fuera de rango descartada)",
  badFlow?.stepIndex === 20 &&
    badFlow?.systems.join(",") === "camaras,alarmas" &&
    badFlow?.cameraCount === null &&
    badFlow?.storageChoice === null,
  JSON.stringify(badFlow),
);

console.log(
  failures === 0
    ? "\nTODAS LAS PRUEBAS PASARON"
    : `\n${failures} PRUEBA(S) FALLARON`,
);
process.exit(failures === 0 ? 0 : 1);
