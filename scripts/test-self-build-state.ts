/**
 * Pruebas por ejecución de la vía «Ya sé lo que necesito»:
 * borrador persistente, total, aviso de compatibilidad, composición
 * del lead (valores completos) en ES y EN, hoja/compartir, y el
 * parser del historial («Mis presupuestos solicitados»).
 *
 * Correr: node --import /tmp/wiztest/register.mjs scripts/test-self-build-state.ts
 */
import {
  SELF_BUILD_ACCESS_STEPS,
  SELF_BUILD_ALARM_STEPS,
  SELF_BUILD_DISK_OPTIONS,
  SELF_BUILD_STEP_SEARCH,
  buildSelfBuildSteps,
  buildSelfBuildStepSequence,
  SELF_BUILD_SCREEN_SECTIONS,
  classifyAccessComponent,
  classifyAlarmComponent,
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
  "solo cámaras: pantallas agrupadas (rediseño 2026-12-18)",
  JSON.stringify(buildSelfBuildSteps(["camaras"])) ===
    JSON.stringify([
      "place",
      "systems",
      "cam-cameras",
      "cam-equipment",
      "summary",
    ]),
);
check(
  "la secuencia por componente se conserva como contenido de las pantallas",
  JSON.stringify(buildSelfBuildStepSequence(["camaras"])) ===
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
  "solo alarmas: 6 pantallas en vez de los 13 pasos de antes (rediseño 2026-12-18)",
  JSON.stringify(buildSelfBuildSteps(["alarmas"])) ===
    JSON.stringify([
      "place",
      "systems",
      "alarm-core",
      "alarm-sensors",
      "alarm-alerts",
      "summary",
    ]),
);
check(
  "las secciones de las pantallas de alarma cubren los 10 componentes en orden",
  JSON.stringify([
    ...(SELF_BUILD_SCREEN_SECTIONS["alarm-core"] ?? []),
    ...(SELF_BUILD_SCREEN_SECTIONS["alarm-sensors"] ?? []),
    ...(SELF_BUILD_SCREEN_SECTIONS["alarm-alerts"] ?? []),
  ]) === JSON.stringify([...SELF_BUILD_ALARM_STEPS]),
);
check(
  "solo acceso: pantallas agrupadas puerta + resto (rediseño 2026-12-18)",
  JSON.stringify(buildSelfBuildSteps(["acceso"])) ===
    JSON.stringify([
      "place",
      "systems",
      "access-door",
      "access-extra",
      "summary",
    ]),
);
check(
  "las secciones de las pantallas de acceso cubren los 7 componentes en orden",
  JSON.stringify([
    ...(SELF_BUILD_SCREEN_SECTIONS["access-door"] ?? []),
    ...(SELF_BUILD_SCREEN_SECTIONS["access-extra"] ?? []),
  ]) === JSON.stringify([...SELF_BUILD_ACCESS_STEPS]),
);
check(
  "los tres sistemas: 10 pantallas en vez de 25 pasos, en orden aunque se marquen al revés",
  JSON.stringify(buildSelfBuildSteps(["acceso", "alarmas", "camaras"])) ===
    JSON.stringify([
      "place",
      "systems",
      "cam-cameras",
      "cam-equipment",
      "alarm-core",
      "alarm-sensors",
      "alarm-alerts",
      "access-door",
      "access-extra",
      "summary",
    ]),
);
check(
  "ámbitos de búsqueda por paso: cámaras/grabadores en su ámbito, accesorios en todo",
  SELF_BUILD_STEP_SEARCH["cam-pick"].scope === "camaras" &&
    SELF_BUILD_STEP_SEARCH["cam-recorder"].scope === "camaras" &&
    SELF_BUILD_STEP_SEARCH["cam-accessories"].scope === "all" &&
    SELF_BUILD_STEP_SEARCH["access-controller"].scope === "acceso",
);
check(
  "cada paso de alarma busca en el ámbito alarmas y declara su componente",
  SELF_BUILD_ALARM_STEPS.every((step) => {
    const config =
      SELF_BUILD_STEP_SEARCH[step as keyof typeof SELF_BUILD_STEP_SEARCH];
    return config?.scope === "alarmas" && Boolean(config?.alarmComponent);
  }),
);
check(
  "cada paso de acceso busca en el ámbito acceso y declara su componente",
  SELF_BUILD_ACCESS_STEPS.every((step) => {
    const config =
      SELF_BUILD_STEP_SEARCH[step as keyof typeof SELF_BUILD_STEP_SEARCH];
    return config?.scope === "acceso" && Boolean(config?.accessComponent);
  }),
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
  "los pasos de alarma no dejan pasar otras familias (la genérica cae en otros)",
  SELF_BUILD_ALARM_STEPS.every((step) => {
    const found = filterProductsForStep(
      mixedResults,
      step as keyof typeof SELF_BUILD_STEP_SEARCH,
    );
    return step === "alarm-other"
      ? found.map((p) => p.sku).join(",") === "ALM-1"
      : found.length === 0;
  }),
);

/* Componentes de alarma: nombres reales del catálogo (2026-12-17) */
const mkAlarm = (
  sku: string,
  name: string,
): import("@/modules/catalog/build-system.service").BuildSystemProduct => ({
  ...mkProduct("alarmas", sku),
  name,
});
const alarmResults = [
  mkAlarm("44518.40.BL3", "Ajax Hub 2 (9NA) black"),
  mkAlarm(
    "DS-PWA32-HS",
    "Panel de Alarma Inalámbrico Hikvision AX PRO de 32 Zonas 433 MHz DS-PWA32-HS",
  ),
  mkAlarm("26702.03.BL3", "Ajax DoorProtect (9NA) black"),
  mkAlarm(
    "DS-PDMC-EG2-WE",
    "Contacto Magnético Inalámbrico Hikvision DS-PDMC-EG2-WE Tri-X 868 MHz para Puertas y Ventanas",
  ),
  mkAlarm("26802.09.BL3", "Ajax MotionProtect (9NA) black"),
  mkAlarm(
    "DS-PDPG12P-EG2-WB",
    "Detector PIR con Rotura de Cristal Inalámbrico Hikvision Tri-X 433 MHz DS-PDPG12P-EG2-WB",
  ),
  mkAlarm("26316.05.BL3", "Ajax GlassProtect (9NA) black"),
  mkAlarm("50555.137.WH3", "Ajax FireProtect 2 RB (Heat/Smoke/CO) (9NA) white"),
  mkAlarm("28297.08.BL3", "Ajax LeaksProtect (9NA) black"),
  mkAlarm("21504.12.BL3", "Ajax Keypad (9NA) black"),
  mkAlarm("28274.11.BL3", "Ajax HomeSiren (9NA) black"),
  mkAlarm("28314.07.BL3", "Ajax StreetSiren (9NA) black"),
  mkAlarm("SF-1A", "Epcom SF-1A — Sirena de alarma"),
  mkAlarm("27401.19.NC3", "Ajax Relay (9NA)"),
  mkAlarm(
    "DS-PDSMK-S-WB",
    "Detector de Humo Fotoeléctrico Hikvision DS-PDSMK-S-WB Inalámbrico 433 MHz con Sirena Integrada",
  ),
];
const skusForStep = (step: string) =>
  filterProductsForStep(
    alarmResults,
    step as keyof typeof SELF_BUILD_STEP_SEARCH,
  )
    .map((p) => p.sku)
    .join(",");
check(
  "el paso de panel solo deja paneles y hubs (con sus kits)",
  skusForStep("alarm-panel") === "44518.40.BL3,DS-PWA32-HS",
);
check(
  "el paso de contactos solo deja contactos de puerta y ventana",
  skusForStep("alarm-contacts") === "26702.03.BL3,DS-PDMC-EG2-WE",
);
check(
  "el paso de movimiento deja el PIR con cristal como movimiento (manda el PIR)",
  skusForStep("alarm-motion") === "26802.09.BL3,DS-PDPG12P-EG2-WB",
);
check(
  "el paso de cristal solo deja el detector de cristal puro",
  skusForStep("alarm-glass") === "26316.05.BL3",
);
check(
  "el paso de humo deja FireProtect y el detector de humo con sirena integrada",
  skusForStep("alarm-smoke") === "50555.137.WH3,DS-PDSMK-S-WB",
);
check(
  "el paso de inundación solo deja detectores de agua",
  skusForStep("alarm-flood") === "28297.08.BL3",
);
check(
  "el paso de teclado solo deja teclados",
  skusForStep("alarm-keypad") === "21504.12.BL3",
);
check(
  "la sirena sin sitio marcado (Epcom) se ofrece en los dos pasos de sirena",
  skusForStep("alarm-siren-indoor") === "28274.11.BL3,SF-1A" &&
    skusForStep("alarm-siren-outdoor") === "28314.07.BL3,SF-1A",
);
check(
  "el paso de otros componentes recoge lo que no es principal (relé)",
  skusForStep("alarm-other") === "27401.19.NC3",
);
check(
  "clasificación directa: el hub es panel y el repetidor cae en otros",
  classifyAlarmComponent({ name: "Ajax Hub 2 Plus (9NA) white", sku: "44527.40.WH3" }) ===
    "panel" &&
    classifyAlarmComponent({ name: "Ajax ReX (9NA) black", sku: "28308.37.BL3" }) ===
      "other",
);
check(
  "los pasos de acceso no dejan pasar otras familias (la genérica cae en otros)",
  SELF_BUILD_ACCESS_STEPS.every((step) => {
    const found = filterProductsForStep(
      [...mixedResults, mkProduct("acceso", "ACC-GEN")],
      step as keyof typeof SELF_BUILD_STEP_SEARCH,
    );
    return step === "access-other"
      ? found.map((p) => p.sku).join(",") === "ACC-GEN"
      : found.length === 0;
  }),
);

/* Componentes de control de acceso: nombres reales del catálogo (2026-12-17) */
const mkAccess = (
  sku: string,
  name: string,
): import("@/modules/catalog/build-system.service").BuildSystemProduct => ({
  ...mkProduct("acceso", sku),
  name,
});
const accessResults = [
  mkAccess(
    "DS-K2604T",
    "Controlador de Acceso Hikvision DS-K2604T de 4 Puertas con TCP/IP, RS-485 y Wiegand",
  ),
  mkAccess("OER-501", "Uniview Single Door Access Controller – OER-501"),
  mkAccess(
    "DS-K1107AMK",
    "Lector de Tarjetas Hikvision DS-K1107AMK M1 con Teclado, RS-485 y Wiegand",
  ),
  mkAccess(
    "DS-K1T342DWX",
    "Terminal de Reconocimiento Facial Hikvision DS-K1T342DWX con Pantalla Táctil de 4.3 Pulgadas, Tarjeta M1 y DESFire, PoE y Wi-Fi",
  ),
  mkAccess("MAG600NLED", "AccessPRO MAG600NLED — Cerradura electromagnética"),
  mkAccess("PRO131A", "AccessPRO PRO131A — Contrachapa eléctrica"),
  mkAccess("ACCESK1LTR", "AccessPRO ACCESK1LTR — Botón de salida"),
  mkAccess("ISOPROX", "HID ISOPROX — Tarjeta de proximidad"),
  mkAccess("38217.89.BL", "Ajax Pass ASP black"),
  mkAccess("X915S", "Akuvox X915S — Estación de puerta"),
  mkAccess(
    "OEU-201S-HMK-W",
    "Estación de Puerta Uniview OEU-201S-HMK-W para Villa con Botón Mecánico, Lector de Tarjetas, PoE y Wi-Fi, IP65",
  ),
  mkAccess("AP-1000-HD", "AccessPRO AP-1000-HD — Torniquete industrial"),
  mkAccess(
    "DS-K3B601-M/MPg-Dp65",
    "Hikvision DS-K3B601-M/MPg-Dp65 — Torniquete batiente (swing barrier) pedestal central, carril de 650 mm, con lector IC y previsión para terminal facial con medición de temperatura",
  ),
  mkAccess("1473-121", "DoorKing 1473-121 — Tarjeta de control"),
];
const accessSkusForStep = (step: string) =>
  filterProductsForStep(
    accessResults,
    step as keyof typeof SELF_BUILD_STEP_SEARCH,
  )
    .map((p) => p.sku)
    .join(",");
check(
  "el paso de controladora solo deja controladoras (ES y EN)",
  accessSkusForStep("access-controller") === "DS-K2604T,OER-501",
);
check(
  "el paso de lectores deja lectores y terminales (el de tarjetas M1 no es credencial)",
  accessSkusForStep("access-readers") === "DS-K1107AMK,DS-K1T342DWX",
);
check(
  "el paso de cerraduras deja electroimanes y contrachapas",
  accessSkusForStep("access-locks") === "MAG600NLED,PRO131A",
);
check(
  "el paso de botones de salida solo deja botones de salida",
  accessSkusForStep("access-exit") === "ACCESK1LTR",
);
check(
  "el paso de credenciales deja tarjetas de proximidad y el Pass de Ajax",
  accessSkusForStep("access-credentials") === "ISOPROX,38217.89.BL",
);
check(
  "el paso de intercomunicación deja estaciones de puerta (aunque traigan lector)",
  accessSkusForStep("access-intercom") === "X915S,OEU-201S-HMK-W",
);
check(
  "el paso de otros componentes recoge torniquetes y placas (la tarjeta de control NO es credencial)",
  accessSkusForStep("access-other") ===
    "AP-1000-HD,DS-K3B601-M/MPg-Dp65,1473-121",
);
check(
  "clasificación directa: el controlador de portón es vehicular (otros) y el lector controlador manda por el lector",
  classifyAccessComponent({
    name: "DoorKing 1800-500 — Controlador inteligente de portón",
    sku: "1800-500",
  }) === "other" &&
    classifyAccessComponent({
      name: "ZKTeco AMT-OMNI-AC20-M — Lector controlador biométrico",
      sku: "AMT-OMNI-AC20-M",
    }) === "readers",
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
  badFlow?.stepIndex === 30 &&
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
