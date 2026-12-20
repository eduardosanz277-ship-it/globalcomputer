import {
  getCatalogSupabase,
  withCatalogCache,
} from "@/lib/supabaseCatalogClient";
import {
  alarmProtocol,
  backupBatteryRequired,
  cameraDcWatts,
  cameraPoeWatts,
  cardFrequencies,
  declaresCxn,
  deviceConsumptionW,
  exitButtonInputDocumented,
  injectorInfo,
  lockControlDocumented,
  lockPower,
  OFFICIAL_CAMERA_POE_OVERRIDES,
  powerRequirement,
  psuInfo,
  psuOutputs,
  radioFrequencies,
  readerInterfaceDocumented,
  readerProtocols,
  recorderConsumptionW,
  recorderPoePorts,
  recorderSata,
  relayOutputDocumented,
  specRowsForProduct,
  switchPoeInfo,
  upsWatts,
  type PowerRequirement,
} from "@/lib/spec-crossing";
import { getScenarioSuggestions } from "@/lib/product-scenarios";
import {
  getProductColor,
  getSameColorSiblingId,
} from "@/lib/scenario-color-variants";
import type { StorefrontProductDetail } from "@/modules/catalog/storefront-product-detail.service";
import {
  getStorefrontProductsByIds,
  type StorefrontProduct,
} from "@/modules/catalog/storefront-products.service";

/**
 * Motor de «compra completa» (orden de Jose, 2026-12-05): sugerencias que
 * salen del CRUCE de las fichas técnicas oficiales ya cargadas en el
 * catálogo (ver `lib/spec-crossing.ts`). Nada se inventa: si el cruce no
 * cierra con datos de la ficha de AMBOS productos, no hay sugerencia.
 *
 * Clases:
 *  - expansion-camera (2026-12-19): kit cuyo grabador documentado tiene
 *    más canales que cámaras incluidas → la cámara exacta que el kit ya
 *    trae, para que el cliente agregue las que faltan. Es la primera
 *    sugerencia de la ficha y del carrito.
 *  - poe-switch: kit IP cuyo grabador tiene menos puertos PoE que la
 *    cantidad de cámaras elegida → switch que cubre el déficit (puertos ≥
 *    déficit, presupuesto ≥ déficit × consumo PoE máx. de ESA cámara y
 *    capacidad por puerto verificada en la ficha del switch).
 *  - recorder-disk: DVR/NVR individual sin disco → disco de vigilancia
 *    compatible según bahías y capacidad por bahía de su ficha.
 *  - analog-psu / analog-balun / analog-cable: kit análogo (TurboHD) →
 *    fuente 12 V con canales y amperaje cruzados contra el consumo de la
 *    cámara, y baluns/cable si el contenido documentado del kit no los trae.
 *  - ups: grabador o kit → UPS cuyo vatiaje cubre el consumo del grabador.
 *  - mount / access-part: compatibilidades documentadas ya cargadas en
 *    `product_accessories` (caja/soporte = «montaje recomendado»; lector,
 *    cerradura, botón o fuente de una controladora o kit de acceso).
 *
 * ÁRBOL COMPLETO (2026-12-05, segunda pasada): nodos por familia sobre el
 * mismo principio (disparo desde la ficha de la base, filtro desde la
 * ficha del candidato, verificación numérica):
 *  - poe-injector / dc-psu: alimentación de productos individuales
 *    (cámaras IP y análogas, PTZ, intercomunicadores, acceso, red PD):
 *    PoE declarado → inyector con salida ≥ necesidad; 12/24 V sin PoE →
 *    fuente del mismo voltaje con amperaje ≥ consumo. Guardias: los PSE
 *    (grabadores/switches con presupuesto PoE) son FUENTES, no cargas;
 *    kits, grabadores, CAME y alarmas quedan fuera de este transversal.
 *  - ups-device: equipo de red con consumo parseable → UPS.
 *  - backup-battery: ficha que declara batería de respaldo requerida y
 *    sistema de 12 V → batería 12 V del catálogo.
 *  - intercom-monitor / intercom-lock: pares documentados en
 *    product_accessories (hoy 0 cargados: el nodo está vivo y dispara en
 *    cuanto producción cargue los pares del fabricante).
 *  - access-reader / access-lock / access-exit / access-credential:
 *    controladoras y terminales contra lectores (protocolo común),
 *    cerraduras (12 V y corriente contra su salida), botones de salida
 *    (entrada documentada) y credenciales (frecuencia idéntica).
 *  - alarm-hub: dispositivo de alarma → el hub de su marca que declara
 *    su mismo protocolo con nombre (Jeweller / Tri-X).
 *  - came-remote / came-photocell: receptor CAME → transmisor con
 *    frecuencia intersectada; tablero CXN → fotocelda CXN BUS.
 */

export type PoeTier = {
  from: number;
  to: number;
  recorderModel: string;
  recorderPorts: number;
};

export type PurchaseSuggestion =
  | {
      kind: "poe-switch";
      cameraModel: string;
      cameraWatts: number;
      tiers: PoeTier[];
      options: {
        cameras: number;
        deficit: number;
        needW: number;
        product: StorefrontProduct;
        switchPorts: number;
        switchBudgetW: number;
        switchPerPortW: number | null;
      }[];
    }
  | {
      kind: "recorder-disk";
      product: StorefrontProduct;
      bays: number;
      maxPerBayTB: number;
      diskCapacityTB: number;
    }
  | {
      kind: "expansion-camera";
      product: StorefrontProduct;
      cameraModel: string;
      channels: number;
      /** Kit fijo (sin variantes): se pinta siempre con su única opción. */
      fixed: boolean;
      options: { cameras: number; freeChannels: number }[];
    }
  | {
      kind: "analog-psu";
      product: StorefrontProduct;
      cameraModel: string;
      cameraWatts: number;
      psuChannels: number;
      psuAmps: number;
    }
  | { kind: "analog-balun"; product: StorefrontProduct }
  | { kind: "analog-cable"; product: StorefrontProduct }
  | {
      kind: "ups";
      product: StorefrontProduct;
      recorderModel: string;
      consumptionW: number;
      upsWatts: number;
    }
  | { kind: "mount"; product: StorefrontProduct }
  | { kind: "documented"; product: StorefrontProduct }
  | {
      kind: "access-part";
      product: StorefrontProduct;
      role: "reader" | "lock" | "exit-button" | "psu";
    }
  | {
      kind: "poe-injector";
      product: StorefrontProduct;
      needW: number;
      injectorW: number;
      std: string | null;
    }
  | {
      kind: "dc-psu";
      product: StorefrontProduct;
      volts: number;
      currentKind: "DC" | "AC";
      amps: number;
      psuAmps: number;
    }
  | {
      kind: "ups-device";
      product: StorefrontProduct;
      consumptionW: number;
      upsWatts: number;
    }
  | {
      kind: "backup-battery";
      product: StorefrontProduct;
      volts: number;
      ah: number;
    }
  | { kind: "intercom-monitor"; product: StorefrontProduct }
  | { kind: "intercom-lock"; product: StorefrontProduct }
  | {
      kind: "access-reader";
      product: StorefrontProduct;
      protocol: string;
    }
  | { kind: "access-lock"; product: StorefrontProduct }
  | { kind: "access-exit"; product: StorefrontProduct }
  | {
      kind: "access-credential";
      product: StorefrontProduct;
      frequency: string;
    }
  | {
      kind: "alarm-hub";
      product: StorefrontProduct;
      protocol: string;
    }
  | {
      kind: "came-remote";
      product: StorefrontProduct;
      frequencies: string;
    }
  | { kind: "came-photocell"; product: StorefrontProduct };

type SpecRowLite = {
  id: string;
  sku: string;
  name: string;
  brand_id: string;
  brand_type_id?: string | null;
  price_client: number;
  specifications: string | null;
  specifications_en: string | null;
  description: string | null;
  description_en: string | null;
};

const SPEC_SELECT =
  "id, sku, name, brand_id, price_client, specifications, specifications_en, description, description_en";

function plainText(html: string | null | undefined): string {
  return (html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

async function fetchSpecRowBySku(sku: string): Promise<SpecRowLite | null> {
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select(SPEC_SELECT)
    // ilike: los SKU guardados no siempre respetan las mayúsculas del
    // modelo oficial (p. ej. «DS-7732NI-I4/24p» frente a «…/24P»).
    .ilike("sku", sku)
    .eq("active", true)
    .limit(1);
  if (error || !data?.length) return null;
  return data[0] as SpecRowLite;
}

const getSpecRowBySku = withCatalogCache(
  "suggestions:spec-row-by-sku",
  async (sku: string) => fetchSpecRowBySku(sku),
);

type SwitchCandidate = {
  productId: string;
  brandId: string;
  price: number;
  ports: number;
  budgetW: number;
  perPortW: number | null;
};

const getSwitchCandidates = withCatalogCache(
  "suggestions:switch-candidates",
  async (): Promise<SwitchCandidate[]> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT)
      .eq("active", true)
      .ilike("name", "%switch%");
    if (error || !data) return [];
    const out: SwitchCandidate[] = [];
    for (const row of data as SpecRowLite[]) {
      const info = switchPoeInfo(row.name, specRowsForProduct(row));
      // Sin capacidad por puerto verificable (ni valor ni estándar
      // declarado) el cruce no cierra: el switch queda fuera.
      if (!info || info.perPortW == null) continue;
      out.push({
        productId: row.id,
        brandId: row.brand_id,
        price: Number(row.price_client),
        ports: info.ports,
        budgetW: info.budgetW,
        perPortW: info.perPortW,
      });
    }
    return out;
  },
);

type PoolProduct = { productId: string; watts?: number; capacityTB?: number };

/**
 * Pool de discos de vigilancia SUELTOS activos. Antes el nodo apuntaba a
 * un único SKU fijo (WD60PURXDN) que Jose retiró de la tienda («No vendo
 * 6 tb», 2026-12-06): el nodo quedó muerto en silencio. Ahora el pool se
 * descubre del catálogo vivo: producto activo cuyo nombre declara disco
 * de vigilancia (WD Purple, SkyHawk, «disco duro»/«hard drive») con
 * capacidad en TB legible, excluyendo grabadores, kits y servidores de
 * almacenamiento (esos no son el disco que se monta en la bahía). Si el
 * pool está vacío (hoy no hay disco suelto activo en la tienda), el nodo
 * simplemente no dispara: no se sugiere lo que no se vende.
 */
const getDiskProducts = withCatalogCache(
  "suggestions:disk-pool",
  async (): Promise<PoolProduct[]> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT)
      .eq("active", true)
      .or(
        "name.ilike.%purple%,name.ilike.%skyhawk%,name.ilike.%disco duro%,name.ilike.%hard drive%",
      );
    if (error || !data) return [];
    const out: PoolProduct[] = [];
    for (const row of data as SpecRowLite[]) {
      const name = row.name ?? "";
      if (/NVR|DVR|XVR|recorder|grabador|\bkit\b|slot|storage server/i.test(name)) {
        continue;
      }
      const text = `${name} ${plainText(row.description)} ${plainText(row.description_en)}`;
      const m = /(\d+(?:[.,]\d+)?)\s*TB/i.exec(text);
      if (!m) continue;
      out.push({
        productId: row.id,
        capacityTB: Number.parseFloat(m[1].replace(",", ".")),
      });
    }
    return out;
  },
);

/** El disco sugerido: el de mayor capacidad que cabe en la bahía según la ficha del grabador. */
function pickDisk(
  pool: PoolProduct[],
  maxPerBayTB: number,
): PoolProduct | null {
  const fitting = pool
    .filter((d) => d.capacityTB != null && d.capacityTB <= maxPerBayTB)
    .sort((a, b) => (b.capacityTB ?? 0) - (a.capacityTB ?? 0));
  return fitting[0] ?? null;
}

const getUpsProducts = withCatalogCache(
  "suggestions:ups",
  async (): Promise<PoolProduct[]> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT)
      .eq("active", true)
      .ilike("name", "%UPS%");
    if (error || !data) return [];
    const out: PoolProduct[] = [];
    for (const row of data as SpecRowLite[]) {
      const w = upsWatts(specRowsForProduct(row));
      if (w) out.push({ productId: row.id, watts: w.value });
    }
    return out;
  },
);

type PsuCandidate = {
  productId: string;
  price: number;
  channels: number;
  amps: number;
};

const getPsuCandidates = withCatalogCache(
  "suggestions:psu",
  async (): Promise<PsuCandidate[]> => {
    const supabase = await getCatalogSupabase();
    const { data: types } = await supabase
      .from("brand_types")
      .select("id")
      .eq("name", "Fuentes de Poder");
    const typeIds = (types ?? []).map((t) => String(t.id));
    if (typeIds.length === 0) return [];
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT)
      .eq("active", true)
      .in("brand_type_id", typeIds);
    if (error || !data) return [];
    const out: PsuCandidate[] = [];
    for (const row of data as SpecRowLite[]) {
      const info = psuInfo(
        specRowsForProduct(row),
        `${plainText(row.description)} ${plainText(row.description_en)}`,
      );
      if (info) {
        out.push({
          productId: row.id,
          price: Number(row.price_client),
          channels: info.channels,
          amps: info.amps,
        });
      }
    }
    return out;
  },
);

const getBalunProductId = withCatalogCache(
  "suggestions:balun",
  async (): Promise<string | null> => {
    const supabase = await getCatalogSupabase();
    const { data } = await supabase
      .from("products")
      .select("id, price_client")
      .eq("active", true)
      .ilike("name", "%balun%")
      .order("price_client", { ascending: true })
      .limit(1);
    return data?.length ? String(data[0].id) : null;
  },
);

const getCableProductId = withCatalogCache(
  "suggestions:cable",
  async (): Promise<string | null> => {
    const known = await fetchSpecRowBySku("DS-1LC1SCA2C-200B");
    if (known) return known.id;
    const supabase = await getCatalogSupabase();
    const { data } = await supabase
      .from("products")
      .select("id, price_client")
      .eq("active", true)
      .ilike("name", "%RG59%")
      .order("price_client", { ascending: true })
      .limit(1);
    return data?.length ? String(data[0].id) : null;
  },
);

// ============================================================================
// Pools del ÁRBOL COMPLETO: cada candidato entra solo si SU propia ficha o
// descripción oficial cargada declara el dato que el nodo cruza.
// ============================================================================

const SPEC_SELECT_T = `${SPEC_SELECT}, brand_type_id`;

async function fetchTypeIdsByName(name: string): Promise<string[]> {
  const supabase = await getCatalogSupabase();
  const { data } = await supabase
    .from("brand_types")
    .select("id")
    .eq("name", name);
  return (data ?? []).map((t) => String(t.id));
}

async function fetchTypeIdsIlike(pattern: string): Promise<string[]> {
  const supabase = await getCatalogSupabase();
  const { data } = await supabase
    .from("brand_types")
    .select("id")
    .ilike("name", pattern);
  return (data ?? []).map((t) => String(t.id));
}

const getBrandIdByName = withCatalogCache(
  "suggestions:brand-id",
  async (name: string): Promise<string | null> => {
    const supabase = await getCatalogSupabase();
    const { data } = await supabase
      .from("brands")
      .select("id")
      .eq("name", name)
      .limit(1);
    return data?.length ? String(data[0].id) : null;
  },
);

async function fetchProductsByTypeIds(typeIds: string[]): Promise<SpecRowLite[]> {
  if (typeIds.length === 0) return [];
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select(SPEC_SELECT_T)
    .eq("active", true)
    .in("brand_type_id", typeIds);
  if (error || !data) return [];
  return data as SpecRowLite[];
}

function descTextOf(row: SpecRowLite): string {
  return `${plainText(row.description)} ${plainText(row.description_en)}`;
}

type InjectorCandidate = {
  productId: string;
  brandId: string;
  price: number;
  outW: number;
};

const getInjectorCandidates = withCatalogCache(
  "suggestions:injectors",
  async (): Promise<InjectorCandidate[]> => {
    const typeIds = await fetchTypeIdsByName("Inyectores PoE");
    const rows = await fetchProductsByTypeIds(typeIds);
    const out: InjectorCandidate[] = [];
    for (const row of rows) {
      const info = injectorInfo(specRowsForProduct(row), descTextOf(row));
      if (!info) continue;
      out.push({
        productId: row.id,
        brandId: row.brand_id,
        price: Number(row.price_client),
        outW: info.outW,
      });
    }
    return out;
  },
);

type PsuOutputCandidate = {
  productId: string;
  price: number;
  outputs: { volts: number; kind: "DC" | "AC"; amps: number }[];
};

const getPsuOutputCandidates = withCatalogCache(
  "suggestions:psu-outputs",
  async (): Promise<PsuOutputCandidate[]> => {
    const typeIds = await fetchTypeIdsByName("Fuentes de Poder");
    const rows = await fetchProductsByTypeIds(typeIds);
    const out: PsuOutputCandidate[] = [];
    for (const row of rows) {
      // El UPS vive en este tipo pero es de otro pool.
      if (/\bUPS\b/i.test(row.name)) continue;
      const outputs = psuOutputs(specRowsForProduct(row), descTextOf(row));
      if (outputs.length === 0) continue;
      out.push({
        productId: row.id,
        price: Number(row.price_client),
        outputs: outputs.map((o) => ({ volts: o.volts, kind: o.kind, amps: o.amps })),
      });
    }
    return out;
  },
);

type BatteryCandidate = { productId: string; price: number; volts: number; ah: number };

const getBatteryCandidates = withCatalogCache(
  "suggestions:batteries",
  async (): Promise<BatteryCandidate[]> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT_T)
      .eq("active", true)
      .or("name.ilike.%batería%,name.ilike.%battery%");
    if (error || !data) return [];
    const out: BatteryCandidate[] = [];
    for (const row of data as SpecRowLite[]) {
      let volts: number | null = null;
      let ah: number | null = null;
      for (const r of specRowsForProduct(row)) {
        if (/nominal voltage/i.test(r.label)) {
          const m = /(\d+(?:[.,]\d+)?)\s*V/.exec(r.value);
          if (m) volts = Number.parseFloat(m[1].replace(",", "."));
        }
        if (/rated capacity/i.test(r.label)) {
          const m = /(\d+(?:[.,]\d+)?)\s*Ah/.exec(r.value);
          if (m) ah = Number.parseFloat(m[1].replace(",", "."));
        }
      }
      if (volts != null && ah != null) {
        out.push({
          productId: row.id,
          price: Number(row.price_client),
          volts,
          ah,
        });
      }
    }
    return out.sort((a, b) => a.ah - b.ah);
  },
);

type ReaderCandidate = {
  productId: string;
  brandId: string;
  price: number;
  protocols: string[];
};

const getReaderCandidates = withCatalogCache(
  "suggestions:readers",
  async (): Promise<ReaderCandidate[]> => {
    const typeIds = await fetchTypeIdsIlike("control de acceso");
    const rows = await fetchProductsByTypeIds(typeIds);
    const out: ReaderCandidate[] = [];
    for (const row of rows) {
      if (!/\blector\b|\breader\b/i.test(row.name)) continue;
      const protocols = readerProtocols(specRowsForProduct(row));
      if (protocols.length === 0) continue;
      out.push({
        productId: row.id,
        brandId: row.brand_id,
        price: Number(row.price_client),
        protocols,
      });
    }
    return out;
  },
);

type LockCandidate = {
  productId: string;
  brandId: string;
  price: number;
  volts: number[];
  amps12: number | null;
};

const getLockCandidates = withCatalogCache(
  "suggestions:locks",
  async (): Promise<LockCandidate[]> => {
    const typeIds = [
      ...(await fetchTypeIdsIlike("control de acceso")),
      ...(await fetchTypeIdsByName("Accesorios")),
    ];
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT_T)
      .eq("active", true)
      .or(
        "name.ilike.%cerradura%,name.ilike.%maglock%,name.ilike.%chapa%,name.ilike.%electroim%,name.ilike.%electric strike%",
      );
    if (error || !data) return [];
    const typeSet = new Set(typeIds);
    const out: LockCandidate[] = [];
    for (const row of data as SpecRowLite[]) {
      if (row.brand_type_id && !typeSet.has(String(row.brand_type_id))) continue;
      const power = lockPower(specRowsForProduct(row), descTextOf(row));
      if (power.volts.length === 0) continue;
      out.push({
        productId: row.id,
        brandId: row.brand_id,
        price: Number(row.price_client),
        volts: power.volts,
        amps12: power.amps12,
      });
    }
    return out;
  },
);

const getExitButtonProductId = withCatalogCache(
  "suggestions:exit-button",
  async (): Promise<string | null> => {
    const supabase = await getCatalogSupabase();
    const { data } = await supabase
      .from("products")
      .select("id, price_client")
      .eq("active", true)
      .or("name.ilike.%botón de salida%,name.ilike.%exit button%")
      .order("price_client", { ascending: true })
      .limit(1);
    return data?.length ? String(data[0].id) : null;
  },
);

type CredentialCandidate = {
  productId: string;
  brandId: string;
  price: number;
  frequencies: string[];
};

const getCredentialCandidates = withCatalogCache(
  "suggestions:credentials",
  async (): Promise<CredentialCandidate[]> => {
    const typeIds = await fetchTypeIdsIlike("control de acceso");
    const ajaxId = await getBrandIdByName("Ajax Sys");
    const rows = await fetchProductsByTypeIds(typeIds);
    const out: CredentialCandidate[] = [];
    for (const row of rows) {
      // Las credenciales Ajax son de su ecosistema KeyPad, no genéricas.
      if (ajaxId && row.brand_id === ajaxId) continue;
      if (!/tarjeta de proximidad|tarjeta uhf|\btag\b|proxcard/i.test(row.name)) continue;
      if (/lector|reader|impresora/i.test(row.name)) continue;
      const frequencies = cardFrequencies(specRowsForProduct(row), descTextOf(row));
      if (frequencies.length === 0) continue;
      out.push({
        productId: row.id,
        brandId: row.brand_id,
        price: Number(row.price_client),
        frequencies,
      });
    }
    return out;
  },
);

type AlarmHubCandidate = {
  productId: string;
  brandId: string;
  price: number;
  name: string;
  protocol: string;
};

const getAlarmHubs = withCatalogCache(
  "suggestions:alarm-hubs",
  async (): Promise<AlarmHubCandidate[]> => {
    const typeIds = await fetchTypeIdsByName("Alarmas");
    const rows = await fetchProductsByTypeIds(typeIds);
    const out: AlarmHubCandidate[] = [];
    for (const row of rows) {
      if (!/\bhub\b|panel de alarma|wireless alarm panel|DS-PWA/i.test(row.name)) continue;
      if (/kit/i.test(row.name)) continue;
      const protocol = alarmProtocol(specRowsForProduct(row), descTextOf(row));
      if (!protocol) continue;
      out.push({
        productId: row.id,
        brandId: row.brand_id,
        price: Number(row.price_client),
        name: row.name,
        protocol,
      });
    }
    return out;
  },
);

type CameRemoteCandidate = {
  productId: string;
  price: number;
  frequencies: number[];
};

const getCameTransmitters = withCatalogCache(
  "suggestions:came-transmitters",
  async (): Promise<CameRemoteCandidate[]> => {
    const cameId = await getBrandIdByName("CAME");
    if (!cameId) return [];
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT_T)
      .eq("active", true)
      .eq("brand_id", cameId);
    if (error || !data) return [];
    const out: CameRemoteCandidate[] = [];
    for (const row of data as SpecRowLite[]) {
      if (!/transmisor|transmitter|mando|control remoto/i.test(row.name)) continue;
      if (/panel de control|receptor|receiver/i.test(row.name)) continue;
      const frequencies = radioFrequencies(specRowsForProduct(row));
      if (frequencies.length === 0) continue;
      out.push({
        productId: row.id,
        price: Number(row.price_client),
        frequencies,
      });
    }
    return out.sort((a, b) => a.price - b.price);
  },
);

const getCameCxnPhotocells = withCatalogCache(
  "suggestions:came-cxn-photocells",
  async (): Promise<string[]> => {
    const cameId = await getBrandIdByName("CAME");
    if (!cameId) return [];
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("products")
      .select(SPEC_SELECT_T)
      .eq("active", true)
      .eq("brand_id", cameId)
      .ilike("name", "%fotoc%");
    if (error || !data) return [];
    return (data as SpecRowLite[])
      .filter((row) => declaresCxn(specRowsForProduct(row)))
      .map((row) => row.id);
  },
);

const CAMERA_MODEL_RE = /(DS-2[A-Z][0-9A-Za-z\-/.]*|IPC-[0-9A-Za-z\-/.]+)/g;const RECORDER_MODEL_RE = /((?:DS|iDS)-7[0-9A-Za-z\-/]+)/g;
const TIER_RE =
  /(?:de\s+)?(?:(\d+)\s*(?:u|a)\s*)?(\d+)\s*c[aá]maras?\s+con el\s+(?:NVR\s+)?(DS-[0-9A-Za-z\-/]+)\s+de\s+(\d+)\s+canales PoE/gi;
const ANALOG_CAMERA_RE = /(DS-2CE[0-9A-Za-z./-]+|DS-2AE[0-9A-Za-z./-]+)/g;

function modelsIn(text: string, re: RegExp): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(re)) out.add(m[1].replace(/[./]+$/, ""));
  return [...out];
}

async function cameraPoeWattsFor(model: string) {
  const row = await getSpecRowBySku(model);
  if (row) {
    const w = cameraPoeWatts(specRowsForProduct(row));
    if (w) return { watts: w.value, source: w.source };
  }
  const override = OFFICIAL_CAMERA_POE_OVERRIDES[model.toUpperCase()];
  if (override) return { watts: override.watts, source: override.source };
  return null;
}

async function recorderPortsFor(model: string) {
  const row = await getSpecRowBySku(model);
  if (!row) return null;
  const ports = recorderPoePorts(specRowsForProduct(row), model);
  return ports ? { ports: ports.value, source: ports.source } : null;
}

function pickSwitch(
  candidates: SwitchCandidate[],
  deficit: number,
  wattsEach: number,
  brandId: string,
): SwitchCandidate | null {
  const need = deficit * wattsEach;
  const ok = candidates.filter(
    (c) =>
      c.ports >= deficit &&
      c.budgetW >= need &&
      (c.perPortW == null || c.perPortW >= wattsEach),
  );
  ok.sort((a, b) => {
    const brandDiff =
      (a.brandId === brandId ? 0 : 1) - (b.brandId === brandId ? 0 : 1);
    return brandDiff !== 0 ? brandDiff : a.price - b.price;
  });
  return ok[0] ?? null;
}

/** Watts que un inyector debe entregar para un equipo PoE, según su ficha. */
const POE_STD_DRAW: Record<string, number> = { af: 12.95, at: 25.5, bt: 51 };

function injectorNeedW(req: PowerRequirement, isPtz: boolean): number | null {
  if (req.poeWatts != null) return req.poeWatts;
  if (req.watts != null && (req.poeStd || req.poeGeneric)) return req.watts;
  if (req.poeStd) return POE_STD_DRAW[req.poeStd];
  if (req.poeGeneric && !isPtz) return 25.5;
  return null;
}

/**
 * Guardia PSE: un producto con presupuesto PoE en su ficha, con puertos
 * PoE verificados o que califica como switch PoE es una FUENTE PoE, no
 * una carga: jamás se le sugiere un inyector.
 */
function isPoeSource(
  product: StorefrontProductDetail,
  rows: ReturnType<typeof specRowsForProduct>,
): boolean {
  const text = `${rows.map((r) => `${r.label} = ${r.value}`).join(" ")} ${plainText(product.description)} ${plainText(product.description_en)}`;
  if (/poe.{0,25}budget|budget.{0,25}poe|presupuesto.{0,15}poe/i.test(text)) return true;
  if (switchPoeInfo(product.name, rows) != null) return true;
  if (recorderPoePorts(rows, product.sku) != null) return true;
  return false;
}

/** Corriente máxima que la base declara para la cerradura, si la declara. */
function lockMaxAmps(rows: ReturnType<typeof specRowsForProduct>): number | null {
  const text = rows.map((r) => `${r.label} = ${r.value}`).join(" ");
  const m =
    /door lock[^)]{0,60}?(\d+(?:[.,]\d+)?)\s*A\b/i.exec(text) ??
    /lock[^.;]{0,40}?max[^.;]{0,20}?(\d+(?:[.,]\d+)?)\s*A\b/i.exec(text);
  return m ? Number.parseFloat(m[1].replace(",", ".")) : null;
}

/** Clasificación por nombre de un producto de intercomunicación (la misma heurística del censo). */
function classifyIntercomName(
  name: string,
): "door" | "monitor" | "accessory" | "kit" | "other" {
  if (/\bkit\b/i.test(name)) return "kit";
  if (
    /caja|marco|soporte|cubierta|protector|campana|bracket|housing|cover|frame|visor|rain|shield|adaptador|adapter|fuente|power supply|transformador|bater|battery|cable|switch|inyector|injector|distribuidor|distributor|concentrador/i.test(name)
  ) {
    return "accessory";
  }
  if (
    /monitor|pantalla|estaci[oó]n interior|indoor station|indoor unit|unidad interior/i.test(name)
  ) {
    return "monitor";
  }
  if (
    /estaci[oó]n de puerta|door station|panel de entrada|frente de calle|videoportero|doorbell|timbre|unidad exterior|outdoor station|sistema de entrada|entry system|entry panel/i.test(name)
  ) {
    return "door";
  }
  return "other";
}

function classifyAccessory(
  product: StorefrontProduct,
): "mount" | "reader" | "lock" | "exit-button" | "psu" | null {
  const s = `${product.name} ${product.category_name ?? ""}`.toLowerCase();
  if (/junction box|caja de conexiones|caja de conexión/.test(s)) return "mount";
  if (/soporte|bracket|montaje|mount/.test(s)) return "mount";
  if (/lector|reader/.test(s)) return "reader";
  if (/cerradura|chapa|magn[eé]tic|electric lock|maglock/.test(s)) return "lock";
  if (/bot[oó]n de salida|exit button|push button/.test(s)) return "exit-button";
  if (/fuente de poder|power supply/.test(s)) return "psu";
  return null;
}

// ============================================================================
// REGLA DE JOSE (2026-12-19, universal para todo el catálogo): las
// sugerencias COMPLETAN o EXPANDEN el producto base, nunca son sustitutos
// de su misma clase. Un kit sugiere primero la cámara exacta que ya trae
// (si su grabador tiene canales libres) y el disco que le falta; después
// los compatibles documentados. Un grabador sugiere su disco y sus
// documentados; una cámara, sus documentados (montaje, alimentación,
// grabador documentado), nunca otra cámara. El relleno «más de la misma
// categoría» queda prohibido en ficha y en carrito.
// ============================================================================

export type StorefrontProductClass = "kit" | "recorder" | "camera" | "other";

/**
 * Clase comercial de un producto según su tipo de catálogo y, en su
 * defecto, su nombre. Solo se usa para (a) disparar la lógica de
 * completación propia de cada clase y (b) vetar sustitutos de la misma
 * clase en las sugerencias.
 */
export function classifyProductClass(input: {
  name: string;
  typeName?: string | null;
  typeSlug?: string | null;
}): StorefrontProductClass {
  const type = `${input.typeName ?? ""} ${input.typeSlug ?? ""}`
    .toLowerCase()
    .replace(/-/g, " ");
  const name = input.name ?? "";
  if (
    /\bkits?\b/.test(type) ||
    (/\bkit\b/i.test(name) &&
      /c[aá]mara|camera|canal|channel|\bnvr\b|\bdvr\b/i.test(name))
  ) {
    return "kit";
  }
  if (
    /\b(nvr|dvr)\b/.test(type) ||
    (/\b(NVR|DVR|XVR)\b/.test(name) && !/c[aá]mara|camera/i.test(name))
  ) {
    return "recorder";
  }
  if (
    /c[aá]mara|camera|fisheye/.test(type) ||
    /\bserie\b/.test(type) ||
    modelsIn(name, KIT_CAMERA_MODEL_RE).length > 0 ||
    modelsIn(name, ANALOG_CAMERA_RE).length > 0 ||
    /c[aá]mara|camera|turret|bullet|eyeball|\bdomo\b|dome|fisheye|\bptz\b/i.test(
      name,
    )
  ) {
    return "camera";
  }
  return "other";
}

/** ¿El candidato es un sustituto de la misma clase que la base? */
export function isSameClassSubstitute(
  baseClass: StorefrontProductClass,
  candidate: { name: string; typeName?: string | null; typeSlug?: string | null },
): boolean {
  if (baseClass === "other") return false;
  return classifyProductClass(candidate) === baseClass;
}

export type DocumentedComposition = {
  channels: number;
  camerasIncluded: number;
  cameraModel: string | null;
  recorderModel: string | null;
  /** true = trae disco documentado; false = sin disco documentado; null = no consta. */
  includesDisk: boolean | null;
};

const UNIVIEW_RECORDER_RE = /\b(NVR\d{3}-[0-9A-Za-z\-/]+|XVR\d{3}-[0-9A-Za-z\-/]+)/g;

// OJO: CAMERA_MODEL_RE (arriba) exige «IPC-» con guion y NUNCA casa los
// modelos Uniview reales («IPC3614LB-AF28K-DL», sin guion tras IPC).
// Para la composición de kits se usa esta variante que sí los casa; no
// se toca la compartida para no alterar el nodo poe-switch existente.
const KIT_CAMERA_MODEL_RE = /(DS-2[A-Z][0-9A-Za-z\-/.]*|IPC[0-9][0-9A-Za-z\-/.]*)/g;

function channelsIn(text: string): number | null {
  const m =
    /(\d+)\s*canales/i.exec(text) ??
    /(\d+)[-\s]channels?\b/i.exec(text) ??
    /(\d+)\s*CH\b/.exec(text);
  return m ? Number.parseInt(m[1], 10) : null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Cantidad de cámaras y modelo exacto que un kit trae, leídos SOLO de su
 * propio texto documentado (nombre y descripción): «6 cámaras turret …
 * IPC3614LB-AF28K-DL», «6 x IPC3614LB-AF28K-DL … cameras». Si la cantidad
 * y el modelo no aparecen juntos y explícitos, no hay composición.
 */
const COUNT_WORDS: Record<string, number> = {
  un: 1, una: 1, uno: 1, one: 1,
  dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4,
  cinco: 5, five: 5, seis: 6, six: 6, siete: 7, seven: 7,
  ocho: 8, eight: 8, nueve: 9, nine: 9, diez: 10, ten: 10,
  once: 11, eleven: 11, doce: 12, twelve: 12,
  dieciseis: 16, sixteen: 16,
};

function countValue(token: string): number | null {
  const t = token
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (/^\d+$/.test(t)) return Number.parseInt(t, 10);
  return COUNT_WORDS[t] ?? null;
}

function cameraBundleIn(
  text: string,
): { count: number; model: string } | null {
  const segments = text.split(/[•\n.;]+/);
  for (const seg of segments) {
    const models = [
      ...modelsIn(seg, KIT_CAMERA_MODEL_RE),
      ...modelsIn(seg, ANALOG_CAMERA_RE),
    ];
    if (models.length === 0) continue;
    // Cantidad en dígitos o en palabra: los kits EKI documentan
    // «doce cámaras turret DS-2CD1343G2-LIUF» y sin la palabra el
    // conteo no cerraba y el kit se quedaba sin expansión (barrido
    // de escenarios 2026-12-19, EKI-K164T412H: 12 de 16 canales).
    const byCountWord =
      /((?:\d+|una?|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|dieciséis|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|sixteen))\s*(?:x\s*)?(?:cámaras?|cameras?)\b/i.exec(seg);
    if (byCountWord) {
      const count = countValue(byCountWord[1]);
      if (count != null) return { count, model: models[0] };
    }
    for (const model of models) {
      const byTimes = new RegExp(
        `(\\d+)\\s*x\\s*${escapeRegExp(model)}`,
        "i",
      ).exec(seg);
      if (byTimes) {
        return { count: Number.parseInt(byTimes[1], 10), model };
      }
    }
  }
  return null;
}

const LABELED_CAMERA_RES = [
  /c[aá]mara del sistema\s*:\s*/i,
  /camera of the system\s*:\s*/i,
  /c[aá]mara incluida\s*:\s*/i,
  /included camera\s*:\s*/i,
];
const CHOOSE_QTY_RE =
  /(?:cantidad de c[aá]maras a elegir|cameras? to choose|c[aá]maras a elegir)\s*:\s*([\d][\d,\s]*)/i;

/**
 * Cámara de un kit CONFIGURABLE declarada con etiqueta explícita en su
 * propio texto («Cámara del sistema: DS-2CD2183G0-I» o el nombre
 * «…con cámaras DS-2CD2183G0-I y grabador…») junto a la lista de
 * cantidades a elegir («Cantidad de cámaras a elegir: 8, 12, …, 32»).
 * Es el formato documentado de los kits Hikvision configurables: sin
 * este pase, `cameraBundleIn` no cierra (la cantidad y el modelo no
 * aparecen en la misma frase) y el kit se quedaba sin su cámara de
 * expansión — el KIT-DS-2CD2183G0-I solo sugería otro grabador
 * (barrido de escenarios 2026-12-19). La cantidad que se devuelve es
 * la menor elegible: con variantes, las opciones salen de las
 * variantes; sin variantes, es la configuración documentada mínima.
 * Sin lista de cantidades no hay base para canales libres: no se
 * fuerza nada.
 */
function labeledCameraBundleIn(
  text: string,
): { count: number; model: string } | null {
  const qtyMatch = CHOOSE_QTY_RE.exec(text);
  if (!qtyMatch) return null;
  const quantities = qtyMatch[1]
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (quantities.length === 0) return null;
  const count = Math.min(...quantities);
  const isCameraModel = (token: string) =>
    modelsIn(token, KIT_CAMERA_MODEL_RE).includes(token) ||
    modelsIn(token, ANALOG_CAMERA_RE).includes(token);
  for (const labelRe of LABELED_CAMERA_RES) {
    const m = labelRe.exec(text);
    if (!m) continue;
    const rest = text.slice(m.index + m[0].length);
    const token = /^\s*([0-9A-Za-z][0-9A-Za-z\-/.]*)/
      .exec(rest)?.[1]
      ?.replace(/[./]+$/, "");
    if (token && isCameraModel(token)) return { count, model: token };
  }
  const nameMatch =
    /con c[aá]maras?\s+([0-9A-Za-z][0-9A-Za-z\-/.]*)\s+y grabador/i.exec(text);
  if (nameMatch) {
    const model = nameMatch[1].replace(/[./]+$/, "");
    if (isCameraModel(model)) return { count, model };
  }
  return null;
}

function includesDiskIn(text: string): boolean | null {
  if (
    /sin disco|disco no incluido|no incluye disco|disco duro no incluido|without (a )?hard drive|no hdd|hard drive not included/i.test(
      text,
    )
  ) {
    return false;
  }
  if (
    /disco (duro )?de [\d.,]+\s*TB incluido|incluye (un )?disco|disco (duro )?incluido|with (a )?[\d.,]+\s*TB (hard drive|hdd)|hard drive included|hdd included/i.test(
      text,
    )
  ) {
    return true;
  }
  return null;
}

/**
 * Composición documentada de un kit (o equipo con grabador) desde su
 * propio nombre y descripción. Devuelve null si canales y cámaras no
 * cierran con números explícitos: sin composición no se fuerza nada.
 */
export function parseDocumentedComposition(
  nameText: string,
  descText: string,
): DocumentedComposition | null {
  const channels = channelsIn(nameText) ?? channelsIn(descText);
  const bundle =
    cameraBundleIn(nameText) ??
    cameraBundleIn(descText) ??
    labeledCameraBundleIn(`${nameText} ${descText}`);
  if (channels == null || !bundle) return null;
  const recorderModel =
    modelsIn(`${nameText} ${descText}`, RECORDER_MODEL_RE)[0] ??
    modelsIn(`${nameText} ${descText}`, UNIVIEW_RECORDER_RE)[0] ??
    null;
  if (recorderModel && bundle.model === recorderModel) return null;
  return {
    channels,
    camerasIncluded: bundle.count,
    cameraModel: bundle.model,
    recorderModel,
    includesDisk: includesDiskIn(`${nameText} ${descText}`),
  };
}

/** Base mínima para calcular completaciones (ficha o carrito). */
export type CompletionBase = {
  id: string;
  sku: string;
  name: string;
  name_en?: string | null;
  brand_id: string;
  brand_type_name?: string | null;
  description?: string | null;
  description_en?: string | null;
  specifications?: string | null;
  specifications_en?: string | null;
  variants?: { option_values?: Record<string, string> }[] | null;
};

function compositionOf(base: CompletionBase): DocumentedComposition | null {
  const nameText = `${base.name} ${base.name_en ?? ""}`;
  const descText = `${plainText(base.description_en)} ${plainText(base.description)}`;
  return parseDocumentedComposition(nameText, descText);
}

/**
 * Modelo del grabador que la propia ficha del kit declara traer
 * («compuesto por el grabador X y cámaras Y»): ese grabador ya viene
 * en el kit y no es una completación — sugerirlo en «Completa tu
 * compra» ofrece al cliente lo que ya está comprando (barrido de
 * escenarios 2026-12-19: los kits Hikvision configurables sugerían su
 * propio NVR/DVR por las filas documentadas). Devuelve null si la
 * composición no cierra o no nombra grabador.
 */
export function getIncludedRecorderModel(
  base: CompletionBase,
): string | null {
  return compositionOf(base)?.recorderModel ?? null;
}

/**
 * ¿El SKU candidato es el grabador incluido del kit? La comparación
 * normaliza el prefijo «iDS» del modelo: el texto del kit lo escribe
 * a menudo «IDS-7208…» y el regex de grabador captura «DS-7208…»,
 * mientras el SKU del producto es «iDS-7208…».
 */
export function isIncludedRecorderSku(
  sku: string,
  recorderModel: string,
): boolean {
  const norm = (s: string) =>
    s.toUpperCase().replace(/^I(?=DS-)/, "").trim();
  return norm(sku) === norm(recorderModel);
}

async function cardForProductId(
  productId: string,
): Promise<StorefrontProduct | null> {
  const products = await getStorefrontProductsByIds([productId]);
  return products[0] ?? null;
}

/**
 * Cámara de expansión de un kit: la misma cámara que el kit ya trae,
 * cuando el grabador documentado tiene canales libres. En kits
 * configurables hay una opción por cantidad elegible; en kits fijos, la
 * única opción es su cantidad documentada.
 */
export async function getKitExpansionSuggestion(
  base: CompletionBase,
): Promise<Extract<PurchaseSuggestion, { kind: "expansion-camera" }> | null> {
  const comp = compositionOf(base);
  if (!comp || !comp.cameraModel || comp.channels <= 0) return null;
  const camRow = await getSpecRowBySku(comp.cameraModel);
  if (!camRow || camRow.id === base.id) return null;
  // Variante de color (Jose 2026-12-19 21:39): si el kit tiene color
  // definido y su cámara existe en ese color, la expansión es la
  // cámara de SU color, nunca la del color contrario.
  let expansionCardId = camRow.id;
  let expansionModel = comp.cameraModel;
  const baseColor = getProductColor(base.id);
  if (baseColor) {
    const siblingId = getSameColorSiblingId(camRow.id, baseColor);
    if (siblingId) {
      const siblingCard = await cardForProductId(siblingId);
      if (siblingCard) {
        expansionCardId = siblingId;
        expansionModel = siblingCard.sku || comp.cameraModel;
      }
    }
  }
  const variantQuantities = [
    ...new Set(
      (base.variants ?? [])
        .map((v) => Number.parseInt(v.option_values?.cameras ?? "", 10))
        .filter((n) => Number.isFinite(n)),
    ),
  ].sort((a, b) => a - b);
  const quantities =
    variantQuantities.length > 0 ? variantQuantities : [comp.camerasIncluded];
  const options = quantities
    .filter((q) => q < comp.channels)
    .map((q) => ({ cameras: q, freeChannels: comp.channels - q }));
  if (options.length === 0) return null;
  const card = await cardForProductId(expansionCardId);
  if (!card) return null;
  return {
    kind: "expansion-camera",
    product: card,
    cameraModel: expansionModel,
    channels: comp.channels,
    fixed: variantQuantities.length === 0,
    options,
  };
}

/**
 * Disco de completación de un KIT que documenta venir sin disco: bahías
 * y capacidad salen de la ficha del propio kit o, en su defecto, de la
 * ficha del grabador que el kit documenta traer.
 */
export async function getKitDiskSuggestion(
  base: CompletionBase,
): Promise<Extract<PurchaseSuggestion, { kind: "recorder-disk" }> | null> {
  // Kit configurable con opción de disco: el disco se elige en el
  // propio configurador, no se sugiere una tarjeta fija.
  if ((base.variants ?? []).some((v) => v.option_values?.hardDrive)) {
    return null;
  }
  const comp = compositionOf(base);
  if (!comp || comp.includesDisk !== false) return null;
  let sata = recorderSata(specRowsForProduct(base));
  if (!sata && comp.recorderModel) {
    const recorderRow = await getSpecRowBySku(comp.recorderModel);
    if (recorderRow) sata = recorderSata(specRowsForProduct(recorderRow));
  }
  if (!sata) return null;
  const disk = pickDisk(await getDiskProducts(), sata.maxPerBayTB);
  if (!disk || disk.capacityTB == null) return null;
  const card = await cardForProductId(disk.productId);
  if (!card) return null;
  return {
    kind: "recorder-disk",
    product: card,
    bays: sata.bays,
    maxPerBayTB: sata.maxPerBayTB,
    diskCapacityTB: disk.capacityTB,
  };
}

/**
 * Disco de completación de un grabador individual sin disco (mismas
 * guardias que el nodo de la ficha: sin variantes de disco y sin disco
 * declarado en el nombre).
 */
export async function getRecorderDiskSuggestion(
  base: CompletionBase,
): Promise<Extract<PurchaseSuggestion, { kind: "recorder-disk" }> | null> {
  const variants = base.variants ?? [];
  const hasDiskVariants = variants.some((v) => v.option_values?.hardDrive);
  const nameSaysDisk = /\bHDD\b|WD PURPLE|disco incluido/i.test(base.name);
  if (hasDiskVariants || nameSaysDisk) return null;
  const sata = recorderSata(specRowsForProduct(base));
  if (!sata) return null;
  const disk = pickDisk(await getDiskProducts(), sata.maxPerBayTB);
  if (!disk || disk.capacityTB == null) return null;
  const card = await cardForProductId(disk.productId);
  if (!card) return null;
  return {
    kind: "recorder-disk",
    product: card,
    bays: sata.bays,
    maxPerBayTB: sata.maxPerBayTB,
    diskCapacityTB: disk.capacityTB,
  };
}

const COMPLETION_SELECT =
  "id, sku, name, name_en, brand_id, specifications, specifications_en, description, description_en, brand_types ( name )";

/** Bases de completación para un conjunto de productos (uso del carrito). */
export async function fetchCompletionBases(
  ids: string[],
): Promise<Map<string, CompletionBase>> {
  const out = new Map<string, CompletionBase>();
  if (ids.length === 0) return out;
  const supabase = await getCatalogSupabase();
  const { data, error } = await supabase
    .from("products")
    .select(COMPLETION_SELECT)
    .in("id", ids);
  if (error || !data) return out;
  const variantsByProduct = new Map<
    string,
    { option_values?: Record<string, string> }[]
  >();
  try {
    const { data: variantRows } = await supabase
      .from("product_variants")
      .select("product_id, option_values")
      .in("product_id", ids);
    for (const row of (variantRows ?? []) as {
      product_id: string;
      option_values?: unknown;
    }[]) {
      const list = variantsByProduct.get(String(row.product_id)) ?? [];
      list.push({
        option_values:
          row.option_values && typeof row.option_values === "object"
            ? (row.option_values as Record<string, string>)
            : {},
      });
      variantsByProduct.set(String(row.product_id), list);
    }
  } catch {
    // Sin tabla de variantes, los kits se tratan como fijos.
  }
  for (const row of data as unknown as Record<string, unknown>[]) {
    const id = String(row.id);
    const typeRel = row.brand_types as
      | { name?: unknown }
      | { name?: unknown }[]
      | null;
    const typeRow = Array.isArray(typeRel) ? typeRel[0] : typeRel;
    out.set(id, {
      id,
      sku: String(row.sku ?? ""),
      name: String(row.name ?? ""),
      name_en: (row.name_en as string | null) ?? null,
      brand_id: String(row.brand_id ?? ""),
      brand_type_name:
        typeRow?.name != null ? String(typeRow.name) : null,
      description: (row.description as string | null) ?? null,
      description_en: (row.description_en as string | null) ?? null,
      specifications: (row.specifications as string | null) ?? null,
      specifications_en: (row.specifications_en as string | null) ?? null,
      variants: variantsByProduct.get(id) ?? [],
    });
  }
  return out;
}

export async function getPurchaseSuggestions(
  product: StorefrontProductDetail,
  accessoryProducts: StorefrontProduct[],
): Promise<PurchaseSuggestion[]> {
  const suggestions: PurchaseSuggestion[] = [];
  // Completación prioritaria (regla de Jose 2026-12-19): la cámara de
  // expansión del propio kit y el disco que le falta van ANTES que los
  // compatibles documentados y que cualquier otro nodo de cruce.
  const baseClass = classifyProductClass({
    name: product.name,
    typeName: product.brand_type_name,
  });
  const completionPriority: PurchaseSuggestion[] = [];
  if (baseClass === "kit") {
    const expansion = await getKitExpansionSuggestion(product);
    if (expansion) completionPriority.push(expansion);
    const kitDisk = await getKitDiskSuggestion(product);
    if (kitDisk) completionPriority.push(kitDisk);
  }
  const variants = product.variants ?? [];
  const cameraQuantities = [
    ...new Set(
      variants
        .map((v) => Number.parseInt(v.option_values?.cameras ?? "", 10))
        .filter((n) => Number.isFinite(n)),
    ),
  ].sort((a, b) => a - b);
  const isKit = cameraQuantities.length > 0;
  const descText = `${plainText(product.description_en)} ${plainText(product.description)}`;

  const cardById = new Map<string, StorefrontProduct>();
  const cardsFor = async (ids: string[]) => {
    const missing = ids.filter((id) => !cardById.has(id));
    if (missing.length) {
      for (const p of await getStorefrontProductsByIds(missing)) {
        cardById.set(p.id, p);
      }
    }
    return ids
      .map((id) => cardById.get(id))
      .filter((p): p is StorefrontProduct => Boolean(p));
  };

  // ---------- Kits: grabador(es) documentados en la descripción ----------
  let kitRecorder: { model: string; consumptionW: number } | null = null;
  if (isKit) {
    const recorderModels = modelsIn(descText, RECORDER_MODEL_RE);

    // Clase PoE: tramos por cantidad (mapeo documentado) o grabador único.
    const tiers: PoeTier[] = [];
    for (const m of descText.matchAll(TIER_RE)) {
      const model = m[3];
      const verified = await recorderPortsFor(model);
      if (verified && verified.ports === Number.parseInt(m[4], 10)) {
        tiers.push({
          from: m[1] ? Number.parseInt(m[1], 10) : Number.parseInt(m[2], 10),
          to: Number.parseInt(m[2], 10),
          recorderModel: model,
          recorderPorts: verified.ports,
        });
      }
    }
    if (tiers.length === 0 && recorderModels.length === 1) {
      const verified = await recorderPortsFor(recorderModels[0]);
      if (verified) {
        tiers.push({
          from: cameraQuantities[0],
          to: cameraQuantities[cameraQuantities.length - 1],
          recorderModel: recorderModels[0],
          recorderPorts: verified.ports,
        });
      }
    }

    const cameraModels = modelsIn(descText, CAMERA_MODEL_RE);
    const analogModels = modelsIn(descText, ANALOG_CAMERA_RE);

    if (tiers.length > 0) {
      let cam: { model: string; watts: number } | null = null;
      for (const model of cameraModels) {
        const w = await cameraPoeWattsFor(model);
        if (w) {
          cam = { model, watts: w.watts };
          break;
        }
      }
      if (cam) {
        const candidates = await getSwitchCandidates();
        const options: Extract<PurchaseSuggestion, { kind: "poe-switch" }>["options"] = [];
        for (const qty of cameraQuantities) {
          const tier =
            tiers.find((t) => qty >= t.from && qty <= t.to) ?? tiers[tiers.length - 1];
          const deficit = qty - tier.recorderPorts;
          if (deficit <= 0) continue;
          const picked = pickSwitch(candidates, deficit, cam.watts, product.brand_id);
          if (!picked) continue;
          const [card] = await cardsFor([picked.productId]);
          if (!card) continue;
          options.push({
            cameras: qty,
            deficit,
            needW: Math.round(deficit * cam.watts * 10) / 10,
            product: card,
            switchPorts: picked.ports,
            switchBudgetW: picked.budgetW,
            switchPerPortW: picked.perPortW,
          });
        }
        if (options.length > 0) {
          suggestions.push({
            kind: "poe-switch",
            cameraModel: cam.model,
            cameraWatts: cam.watts,
            tiers,
            options,
          });
        }
      }
    }

    // Clase análoga: fuente 12 V + baluns + cable (contenido documentado
    // de estos kits = cámaras + grabador + disco elegido; la fuente, los
    // baluns y el cable NO vienen incluidos).
    if (analogModels.length > 0) {
      let cam: { model: string; watts: number } | null = null;
      for (const model of analogModels) {
        const row = await getSpecRowBySku(model);
        if (!row) continue;
        const w = cameraDcWatts(specRowsForProduct(row));
        if (w) {
          cam = { model, watts: w.value };
          break;
        }
      }
      if (cam) {
        const psus = await getPsuCandidates();
        const maxQty = cameraQuantities[cameraQuantities.length - 1];
        const perCamAmps = cam.watts / 12;
        const fitting = psus
          .filter((p) => p.amps >= Math.min(maxQty, p.channels) * perCamAmps)
          .sort((a, b) => a.price - b.price);
        const psu = fitting[0];
        if (psu) {
          const [card] = await cardsFor([psu.productId]);
          if (card) {
            suggestions.push({
              kind: "analog-psu",
              product: card,
              cameraModel: cam.model,
              cameraWatts: cam.watts,
              psuChannels: psu.channels,
              psuAmps: psu.amps,
            });
          }
        }
        const balunId = await getBalunProductId();
        if (balunId) {
          const [card] = await cardsFor([balunId]);
          if (card) suggestions.push({ kind: "analog-balun", product: card });
        }
        const cableId = await getCableProductId();
        if (cableId) {
          const [card] = await cardsFor([cableId]);
          if (card) suggestions.push({ kind: "analog-cable", product: card });
        }
      }
    }

    // UPS del kit: consumo del grabador documentado.
    for (const model of recorderModels) {
      const row = await getSpecRowBySku(model);
      if (!row) continue;
      const cons = recorderConsumptionW(specRowsForProduct(row));
      if (cons) {
        kitRecorder = { model, consumptionW: cons.value };
        break;
      }
    }
  }

  // ---------- Grabador individual: disco + UPS ----------
  const typeName = product.brand_type_name ?? "";
  const isRecorder = /^(DVR|NVR)$/i.test(typeName.trim());
  if (isRecorder && !isKit) {
    const rows = specRowsForProduct(product);
    const hasDiskVariants = variants.some((v) => v.option_values?.hardDrive);
    const nameSaysDisk = /\bHDD\b|WD PURPLE|disco incluido/i.test(product.name);
    const sata = recorderSata(rows);
    const disk = sata ? pickDisk(await getDiskProducts(), sata.maxPerBayTB) : null;
    if (!hasDiskVariants && !nameSaysDisk && sata && disk?.capacityTB != null) {
      const [card] = await cardsFor([disk.productId]);
      if (card) {
        suggestions.push({
          kind: "recorder-disk",
          product: card,
          bays: sata.bays,
          maxPerBayTB: sata.maxPerBayTB,
          diskCapacityTB: disk.capacityTB,
        });
      }
    }
    const cons = recorderConsumptionW(rows);
    if (cons) kitRecorder = { model: product.sku, consumptionW: cons.value };
  }

  // ---------- UPS (grabadores y kits con grabador de consumo verificado) ----------
  if (kitRecorder) {
    const upsList = await getUpsProducts();
    const fitting = upsList
      .filter((u) => (u.watts ?? 0) >= kitRecorder!.consumptionW)
      .sort((a, b) => (a.watts ?? 0) - (b.watts ?? 0));
    if (fitting.length > 0) {
      const [card] = await cardsFor([fitting[0].productId]);
      if (card) {
        suggestions.push({
          kind: "ups",
          product: card,
          recorderModel: kitRecorder.model,
          consumptionW: kitRecorder.consumptionW,
          upsWatts: fitting[0].watts ?? 0,
        });
      }
    }
  }

  // ==========================================================================
  // ÁRBOL COMPLETO por familias (2026-12-05): cada nodo lee la ficha viva
  // del producto; si el cruce no cierra con datos de ambos lados, no hay
  // sugerencia. Ver el árbol redactado en el informe de la tarea.
  // ==========================================================================
  const ownRows = specRowsForProduct(product);
  const ownDesc = descText;

  // ---------- Alimentación individual: inyector PoE / fuente 12-24 V ----------
  // La exclusión de kits y grabadores se juzga por la CLASE del
  // producto (baseClass), no solo por `isKit`: `isKit` solo detecta
  // kits CONFIGURABLES (con variantes de cantidad de cámaras) y un kit
  // FIJO sin variantes se colaba a este transversal y recibía un
  // inyector PoE aunque su grabador ya trae puertos PoE (barrido de
  // escenarios 2026-12-19: EK-S31P8DLT46 y EKI-K42T44H sugerían el
  // inyector WI-POE31-48V en la ficha).
  const POWER_SKIP_TYPES = new Set([
    "Fuentes de Poder",
    "Inyectores PoE",
    "Extensores PoE",
    "Almacenamiento",
    "Servicios",
    "Repuestos",
    "DVR",
    "NVR",
    "Alarmas",
  ]);
  if (
    !isKit &&
    baseClass !== "kit" &&
    baseClass !== "recorder" &&
    !POWER_SKIP_TYPES.has(typeName) &&
    product.brand_name !== "CAME" &&
    !/solar/i.test(product.name)
  ) {
    const req = powerRequirement(ownRows, ownDesc);
    if (req && !isPoeSource(product, ownRows)) {
      const netInfra =
        /^Redes$/i.test(typeName) && /switch|router|conmutador/i.test(product.name);
      if (!netInfra) {
        if (req.poeStd || req.poeGeneric) {
          const need = injectorNeedW(req, /^Cámaras PTZ$/i.test(typeName));
          if (need != null) {
            const candidates = (await getInjectorCandidates())
              .filter((c) => c.outW >= need)
              .sort((a, b) => {
                const brandDiff =
                  (a.brandId === product.brand_id ? 0 : 1) -
                  (b.brandId === product.brand_id ? 0 : 1);
                return brandDiff !== 0 ? brandDiff : a.price - b.price;
              });
            if (candidates.length > 0) {
              const [card] = await cardsFor([candidates[0].productId]);
              if (card) {
                suggestions.push({
                  kind: "poe-injector",
                  product: card,
                  needW: Math.round(need * 10) / 10,
                  injectorW: candidates[0].outW,
                  std: req.poeStd,
                });
              }
            }
          }
        } else if (req.dcVolts === 12 || req.dcVolts === 24 || req.acVolts === 24) {
          const volts = req.dcVolts === 12 || req.dcVolts === 24 ? req.dcVolts : 24;
          const kind: "DC" | "AC" = req.dcVolts === 12 || req.dcVolts === 24 ? "DC" : "AC";
          if (!req.adapterIncluded) {
            const amps =
              req.amps ?? (req.watts != null ? req.watts / volts : null);
            if (amps != null) {
              const candidates: { productId: string; price: number; amps: number }[] = [];
              for (const cand of await getPsuOutputCandidates()) {
                for (const o of cand.outputs) {
                  if (o.volts === volts && o.kind === kind && o.amps >= amps) {
                    candidates.push({
                      productId: cand.productId,
                      price: cand.price,
                      amps: o.amps,
                    });
                  }
                }
              }
              candidates.sort((a, b) => a.price - b.price);
              if (candidates.length > 0) {
                const [card] = await cardsFor([candidates[0].productId]);
                if (card) {
                  suggestions.push({
                    kind: "dc-psu",
                    product: card,
                    volts,
                    currentKind: kind,
                    amps: Math.round(amps * 100) / 100,
                    psuAmps: candidates[0].amps,
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  // ---------- Red: UPS para equipo con consumo parseable ----------
  if (
    /^(Redes|Transmisores Inalámbricos)$/i.test(typeName) &&
    !/UPS/i.test(product.name)
  ) {
    const cons = deviceConsumptionW(ownRows);
    if (cons) {
      const upsList = await getUpsProducts();
      const fitting = upsList
        .filter((u) => (u.watts ?? 0) >= cons.value)
        .sort((a, b) => (a.watts ?? 0) - (b.watts ?? 0));
      if (fitting.length > 0) {
        const [card] = await cardsFor([fitting[0].productId]);
        if (card) {
          suggestions.push({
            kind: "ups-device",
            product: card,
            consumptionW: cons.value,
            upsWatts: fitting[0].watts ?? 0,
          });
        }
      }
    }
  }

  // ---------- Batería de respaldo requerida (sistema 12 V verificado) ----------
  if (!isKit && baseClass !== "kit" && backupBatteryRequired(ownRows)) {
    const req = powerRequirement(ownRows, ownDesc);
    const ownOutputs = psuOutputs(ownRows, ownDesc);
    const is12V =
      req?.dcVolts === 12 ||
      ownOutputs.some((o) => o.volts === 12 && o.kind === "DC");
    if (is12V) {
      const batteries = (await getBatteryCandidates()).filter((b) => b.volts === 12);
      if (batteries.length > 0) {
        const [card] = await cardsFor([batteries[0].productId]);
        if (card) {
          suggestions.push({
            kind: "backup-battery",
            product: card,
            volts: batteries[0].volts,
            ah: batteries[0].ah,
          });
        }
      }
    }
  }

  // ---------- Compatibilidades documentadas (product_accessories) ----------
  // Orden de Jose: lo documentado por el fabricante para el modelo exacto
  // va PRIMERO en la ficha. Cada fila cargada produce una sugerencia
  // visible en el bloque principal: con su texto específico cuando la
  // clase se reconoce (montaje, pantalla de intercomunicador, parte de
  // control de acceso) y con el texto genérico de compatibilidad
  // documentada en cualquier otro caso. Antes de este pase, una fila cuya
  // clase no calzaba en ninguna categoría —p. ej. la barra 803XA-0050 de
  // la barrera CAME 803BB-0420— no entraba al bloque de sugerencias y
  // solo aparecía, sin explicación, en la parrilla genérica de
  // accesorios: la sugerencia que vende no se veía.
  const documentedSuggestions: PurchaseSuggestion[] = [];
  const documentedDemoted: PurchaseSuggestion[] = [];
  const isIntercomDoor =
    /^(Intercomunicadores|Videoporteros)$/i.test(typeName) &&
    classifyIntercomName(product.name) === "door";
  const isAccessBaseDoc =
    /control de acceso/i.test(typeName) ||
    /control de acceso|access control|kit de acceso/i.test(product.name);
  // Variante de color (Jose 2026-12-19 21:39/21:40): si la base tiene
  // color, el documentado sale en SU color cuando el gemelo existe; si
  // solo existe en otro color, va detrás de los del mismo color.
  const baseColor = getProductColor(product.id);
  for (const accessory of accessoryProducts) {
    if (accessory.id === product.id) continue;
    // Veto de sustitutos (regla de Jose 2026-12-19): un documentado que
    // sea de la misma clase que la base (otro kit, otro grabador, otra
    // cámara) no es una completación y no se sugiere.
    if (
      isSameClassSubstitute(baseClass, {
        name: accessory.name,
        typeSlug: accessory.brand_type_slug,
      })
    ) {
      continue;
    }
    let accProduct = accessory;
    let demoteForColor = false;
    if (baseColor) {
      const siblingId = getSameColorSiblingId(accessory.id, baseColor);
      if (siblingId) {
        const [siblingCard] = await cardsFor([siblingId]);
        if (siblingCard) accProduct = siblingCard;
      } else {
        const accColor = getProductColor(accessory.id);
        if (accColor && accColor !== baseColor) demoteForColor = true;
      }
    }
    const target = demoteForColor ? documentedDemoted : documentedSuggestions;
    const cls = classifyAccessory(accessory);
    if (isIntercomDoor && classifyIntercomName(accessory.name) === "monitor") {
      target.push({ kind: "intercom-monitor", product: accProduct });
    } else if (
      isIntercomDoor &&
      cls === "lock" &&
      relayOutputDocumented(ownRows)
    ) {
      target.push({ kind: "intercom-lock", product: accProduct });
    } else if (cls === "mount") {
      target.push({ kind: "mount", product: accProduct });
    } else if (cls && isAccessBaseDoc) {
      target.push({
        kind: "access-part",
        product: accProduct,
        role: cls,
      });
    } else {
      target.push({ kind: "documented", product: accProduct });
    }
  }
  documentedSuggestions.push(...documentedDemoted);

  // ---------- Control de acceso: lector, cerradura, botón, credenciales ----------
  const isAccessFamily = /control de acceso/i.test(typeName);
  if (isAccessFamily) {
    // Lector: la base es controladora o declara interfaz de lector.
    const baseProtocols = readerProtocols(ownRows);
    if (
      (/controlador|controller/i.test(product.name) ||
        readerInterfaceDocumented(ownRows)) &&
      baseProtocols.length > 0
    ) {
      const candidates = (await getReaderCandidates())
        .filter(
          (r) =>
            r.productId !== product.id &&
            r.protocols.some((p) => baseProtocols.includes(p)),
        )
        .sort((a, b) => {
          const brandDiff =
            (a.brandId === product.brand_id ? 0 : 1) -
            (b.brandId === product.brand_id ? 0 : 1);
          return brandDiff !== 0 ? brandDiff : a.price - b.price;
        });
      if (candidates.length > 0) {
        const shared = candidates[0].protocols.find((p) =>
          baseProtocols.includes(p),
        );
        const [card] = await cardsFor([candidates[0].productId]);
        if (card && shared) {
          suggestions.push({
            kind: "access-reader",
            product: card,
            protocol: shared,
          });
        }
      }
    }
    // Cerradura: la base declara control de cerradura; la cerradura
    // declara 12 V DC y, si la base declara corriente máxima, la respeta.
    if (lockControlDocumented(ownRows)) {
      const maxAmps = lockMaxAmps(ownRows);
      const candidates = (await getLockCandidates())
        .filter(
          (l) =>
            l.productId !== product.id &&
            l.volts.includes(12) &&
            (maxAmps == null || l.amps12 == null || l.amps12 <= maxAmps),
        )
        .sort((a, b) => {
          const brandDiff =
            (a.brandId === product.brand_id ? 0 : 1) -
            (b.brandId === product.brand_id ? 0 : 1);
          return brandDiff !== 0 ? brandDiff : a.price - b.price;
        });
      if (candidates.length > 0) {
        const [card] = await cardsFor([candidates[0].productId]);
        if (card) suggestions.push({ kind: "access-lock", product: card });
      }
    }
    // Botón de salida: la base declara la entrada en su interfaz.
    if (exitButtonInputDocumented(ownRows)) {
      const btnId = await getExitButtonProductId();
      if (btnId && btnId !== product.id) {
        const [card] = await cardsFor([btnId]);
        if (card) suggestions.push({ kind: "access-exit", product: card });
      }
    }
    // Credenciales: frecuencia de lectura idéntica en ambos lados.
    const ownFreqs = cardFrequencies(ownRows, ownDesc);
    const isReaderBase =
      /\blector\b|\breader\b|terminal/i.test(product.name) ||
      ownRows.some((r) => /card reading|lectura de tarjeta|card reader/i.test(r.label));
    if (ownFreqs.length > 0 && isReaderBase) {
      const candidates = (await getCredentialCandidates())
        .filter(
          (c) =>
            c.productId !== product.id &&
            c.frequencies.some((f) => ownFreqs.includes(f)),
        )
        .sort((a, b) => {
          const brandDiff =
            (a.brandId === product.brand_id ? 0 : 1) -
            (b.brandId === product.brand_id ? 0 : 1);
          return brandDiff !== 0 ? brandDiff : a.price - b.price;
        });
      if (candidates.length > 0) {
        const shared = candidates[0].frequencies.find((f) => ownFreqs.includes(f));
        const [card] = await cardsFor([candidates[0].productId]);
        if (card && shared) {
          suggestions.push({
            kind: "access-credential",
            product: card,
            frequency: shared,
          });
        }
      }
    }
  }

  // ---------- Alarmas: del dispositivo a su hub ----------
  if (/^Alarmas$/i.test(typeName) && !/\bhub\b|panel|kit/i.test(product.name)) {
    const protocol = alarmProtocol(ownRows, ownDesc);
    if (protocol) {
      const colorOf = (n: string) =>
        /black|negro/i.test(n) ? "black" : /white|blanco/i.test(n) ? "white" : null;
      const ownColor = colorOf(product.name);
      const candidates = (await getAlarmHubs())
        .filter((h) => h.brandId === product.brand_id && h.protocol === protocol)
        .sort((a, b) => {
          const colorDiff =
            (ownColor && colorOf(a.name) === ownColor ? 0 : 1) -
            (ownColor && colorOf(b.name) === ownColor ? 0 : 1);
          return colorDiff !== 0 ? colorDiff : a.price - b.price;
        });
      if (candidates.length > 0) {
        const [card] = await cardsFor([candidates[0].productId]);
        if (card) {
          suggestions.push({ kind: "alarm-hub", product: card, protocol });
        }
      }
    }
  }

  // ---------- CAME: receptor → transmisor; tablero CXN → fotocelda CXN ----------
  if (product.brand_name === "CAME") {
    if (/receptor|receiver/i.test(product.name)) {
      const ownFreqs = radioFrequencies(ownRows);
      if (ownFreqs.length > 0) {
        const candidates = (await getCameTransmitters()).filter((t) =>
          t.frequencies.some((f) => ownFreqs.includes(f)),
        );
        if (candidates.length > 0) {
          const shared = candidates[0].frequencies.filter((f) =>
            ownFreqs.includes(f),
          );
          const [card] = await cardsFor([candidates[0].productId]);
          if (card) {
            suggestions.push({
              kind: "came-remote",
              product: card,
              frequencies: shared.map((f) => (f === 868 ? "868" : "433.92")).join(" / "),
            });
          }
        }
      }
    }
    if (/panel de control|tablero/i.test(product.name) && declaresCxn(ownRows)) {
      const photocellIds = await getCameCxnPhotocells();
      if (photocellIds.length > 0) {
        const [card] = await cardsFor([photocellIds[0]]);
        if (card) suggestions.push({ kind: "came-photocell", product: card });
      }
    }
  }

  // El disco del grabador individual también es completación
  // prioritaria: sale de la lista general y entra tras la expansión.
  const recorderDiskIdx = suggestions.findIndex(
    (s) => s.kind === "recorder-disk",
  );
  if (recorderDiskIdx >= 0) {
    completionPriority.push(...suggestions.splice(recorderDiskIdx, 1));
  }

  // Capa de ESCENARIO por producto (pase producto por producto, orden
  // de Jose 2026-12-19 21:04): la lista razonada para ESTE producto
  // (expansión de su capacidad libre, esencial que declara no traer y
  // documentados, en ese orden) manda sobre el relleno genérico y sobre
  // los documentados sin ordenar; la fusión de abajo deduplica contra
  // la expansión del kit y el disco, que conservan su frase propia.
  const scenarioSuggestions: PurchaseSuggestion[] = [];
  for (const entry of getScenarioSuggestions(product.id)) {
    const [card] = await cardsFor([entry.id]);
    if (card) scenarioSuggestions.push({ kind: "documented", product: card });
  }

  // Orden (regla de Jose 2026-12-19): primero lo que EXPANDE o completa
  // la base (cámara de expansión del kit, disco faltante), después lo
  // documentado por el fabricante y al final los demás nodos de cruce.
  // Ningún producto se sugiere dos veces en la misma ficha. Y nunca se
  // sugiere el grabador que el propio kit ya trae documentado.
  const ownRecorderModel =
    baseClass === "kit" ? getIncludedRecorderModel(product) : null;
  const seenIds = new Set<string>();
  const merged: PurchaseSuggestion[] = [];
  for (const s of [
    ...completionPriority,
    ...scenarioSuggestions,
    ...documentedSuggestions,
    ...suggestions,
  ]) {
    const pid = s.kind === "poe-switch" ? null : s.product.id;
    if (pid) {
      if (
        ownRecorderModel &&
        s.kind !== "poe-switch" &&
        isIncludedRecorderSku(s.product.sku, ownRecorderModel)
      ) {
        continue;
      }
      if (seenIds.has(pid)) continue;
      seenIds.add(pid);
    }
    merged.push(s);
  }
  return merged;
}
