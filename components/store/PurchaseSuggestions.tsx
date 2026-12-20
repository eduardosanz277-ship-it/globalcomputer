"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { StorefrontProductCard } from "@/components/store/StorefrontProductCard";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import type { PurchaseSuggestion } from "@/modules/catalog/storefront-suggestions.service";
import type { StorefrontProduct } from "@/modules/catalog/storefront-product.shared";
import { cn } from "@/utils/cn";

type Props = {
  suggestions: PurchaseSuggestion[];
  priceTier: StorefrontPriceTier;
  /** Cantidad de cámaras de la configuración elegida (kits); null si no aplica. */
  selectedCameras: number | null;
  /**
   * Árbol público cacheable `(pub)` (proyecto de caché de borde,
   * 2026-12-12): se reenvía a las tarjetas para que no lean
   * `useSearchParams()` (bailout CSR que impide el ISR). Sin la prop el
   * comportamiento es el de siempre.
   */
  staticQueryString?: string;
};

type RenderedSuggestion = {
  key: string;
  reason: string;
  product: StorefrontProduct;
};

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/**
 * Sustituye TODAS las apariciones de cada marcador {clave} de la
 * plantilla. String.replace con patrón de texto solo reemplaza la
 * primera aparición y dejaba marcadores literales a la vista del
 * cliente (el segundo {deficit} de la sugerencia PoE y el segundo
 * {cameras} de la fuente análoga); con split/join se reemplazan todas.
 */
function fill(template: string, values: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(values)) {
    out = out.split(`{${key}}`).join(value);
  }
  return out;
}

/**
 * Bloque «Compra completa recomendada»: sugerencias calculadas por el
 * motor de cruce de fichas (ver modules/catalog/storefront-suggestions.
 * service.ts). Cada tarjeta explica el porqué con los números del cruce
 * y trae su botón de añadir al carrito, como las demás tarjetas.
 * Las sugerencias dinámicas (switch PoE, fuente análoga) se recalculan
 * con la cantidad de cámaras seleccionada y desaparecen si ya no aplican.
 */
export function PurchaseSuggestions({
  suggestions,
  priceTier,
  selectedCameras,
  staticQueryString,
}: Props) {
  const { t } = useI18n();
  const rendered: RenderedSuggestion[] = [];

  for (const s of suggestions) {
    if (s.kind === "poe-switch") {
      if (selectedCameras == null) continue;
      const option = s.options.find((o) => o.cameras === selectedCameras);
      if (!option) continue;
      const tier =
        s.tiers.find(
          (tr) => selectedCameras >= tr.from && selectedCameras <= tr.to,
        ) ?? s.tiers[s.tiers.length - 1];
      if (!tier) continue;
      rendered.push({
        key: `poe-${option.product.id}`,
        product: option.product,
        reason: fill(t("storefront.productDetail.suggestPoeSwitch"), {
          recorder: tier.recorderModel,
          ports: String(tier.recorderPorts),
          cameras: String(selectedCameras),
          deficit: String(option.deficit),
          switchPorts: String(option.switchPorts),
          budget: fmt(option.switchBudgetW),
          need: fmt(option.needW),
          watts: fmt(s.cameraWatts),
          camera: s.cameraModel,
        }),
      });
    } else if (s.kind === "analog-psu") {
      if (selectedCameras == null) continue;
      const totalAmps = (selectedCameras * s.cameraWatts) / 12;
      if (selectedCameras > s.psuChannels || totalAmps > s.psuAmps) continue;
      rendered.push({
        key: `psu-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestAnalogPsu"), {
          cameras: String(selectedCameras),
          camera: s.cameraModel,
          watts: fmt(s.cameraWatts),
          amps: totalAmps.toFixed(2),
          channels: String(s.psuChannels),
          psuAmps: fmt(s.psuAmps),
        }),
      });
    } else if (s.kind === "expansion-camera") {
      // Kit fijo: su única opción se pinta siempre. Kit configurable:
      // solo con la cantidad elegida, como el switch PoE.
      const option = s.fixed
        ? s.options[0]
        : selectedCameras == null
          ? undefined
          : s.options.find((o) => o.cameras === selectedCameras);
      if (!option) continue;
      rendered.push({
        key: `exp-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestExpansionCamera"), {
          cameras: String(option.cameras),
          camera: s.cameraModel,
          channels: String(s.channels),
          free: String(option.freeChannels),
        }),
      });
    } else if (s.kind === "recorder-disk") {
      rendered.push({
        key: `disk-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestRecorderDisk"), {
          bays: String(s.bays),
          max: fmt(s.maxPerBayTB),
          cap: fmt(s.diskCapacityTB),
        }),
      });
    } else if (s.kind === "analog-balun") {
      rendered.push({
        key: `balun-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestAnalogBalun"),
      });
    } else if (s.kind === "analog-cable") {
      rendered.push({
        key: `cable-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestAnalogCable"),
      });
    } else if (s.kind === "ups") {
      rendered.push({
        key: `ups-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestUps"), {
          recorder: s.recorderModel,
          watts: fmt(s.consumptionW),
          upsWatts: fmt(s.upsWatts),
        }),
      });
    } else if (s.kind === "mount") {
      rendered.push({
        key: `mount-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestMount"),
      });
    } else if (s.kind === "documented") {
      rendered.push({
        key: `doc-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestDocumented"),
      });
    } else if (s.kind === "poe-injector") {
      rendered.push({
        key: `injector-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestPoeInjector"), {
          need: fmt(s.needW),
          injectorW: fmt(s.injectorW),
        }),
      });
    } else if (s.kind === "dc-psu") {
      rendered.push({
        key: `dcpsu-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestDcPsu"), {
          volts: fmt(s.volts),
          kind: s.currentKind,
          amps: fmt(s.amps),
          psuAmps: fmt(s.psuAmps),
        }),
      });
    } else if (s.kind === "ups-device") {
      rendered.push({
        key: `upsdev-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestUpsDevice"), {
          watts: fmt(s.consumptionW),
          upsWatts: fmt(s.upsWatts),
        }),
      });
    } else if (s.kind === "backup-battery") {
      rendered.push({
        key: `bat-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestBackupBattery"), {
          volts: fmt(s.volts),
          ah: fmt(s.ah),
        }),
      });
    } else if (s.kind === "intercom-monitor") {
      rendered.push({
        key: `imonitor-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestIntercomMonitor"),
      });
    } else if (s.kind === "intercom-lock") {
      rendered.push({
        key: `ilock-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestIntercomLock"),
      });
    } else if (s.kind === "access-reader") {
      rendered.push({
        key: `reader-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestAccessReader"), {
          protocol: s.protocol,
        }),
      });
    } else if (s.kind === "access-lock") {
      rendered.push({
        key: `alock-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestAccessLock"),
      });
    } else if (s.kind === "access-exit") {
      rendered.push({
        key: `exit-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestAccessExit"),
      });
    } else if (s.kind === "access-credential") {
      rendered.push({
        key: `cred-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestAccessCredential"), {
          frequency: s.frequency,
        }),
      });
    } else if (s.kind === "alarm-hub") {
      rendered.push({
        key: `hub-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestAlarmHub"), {
          protocol: s.protocol,
        }),
      });
    } else if (s.kind === "came-remote") {
      rendered.push({
        key: `remote-${s.product.id}`,
        product: s.product,
        reason: fill(t("storefront.productDetail.suggestCameRemote"), {
          frequencies: s.frequencies,
        }),
      });
    } else if (s.kind === "came-photocell") {
      rendered.push({
        key: `photocell-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestCamePhotocell"),
      });
    } else if (s.kind === "access-part") {
      rendered.push({
        key: `access-${s.product.id}`,
        product: s.product,
        reason: t(`storefront.productDetail.suggestAccess.${s.role}`),
      });
    }
  }

  if (rendered.length === 0) return null;

  /**
   * Presentación (mejora UI 2026-12-14): las sugerencias se agrupan por
   * motivo idéntico. Un grupo con varias tarjetas (p. ej. las monturas
   * documentadas para el modelo) muestra el motivo una sola vez como
   * caption y las tarjetas en rejilla responsive, como el catálogo; antes
   * cada tarjeta repetía la misma frase en una fila de dos columnas con
   * la izquierda casi vacía y la sección se hacía larguísima y se veía
   * rota. Solo un motivo LARGO y único (los cálculos de switch PoE o
   * fuente, que sí llenan la columna de texto) conserva la fila
   * texto + tarjeta original.
   */
  const LONG_REASON_CHARS = 140;
  const groups: { reason: string; items: RenderedSuggestion[] }[] = [];
  for (const item of rendered) {
    const group = groups.find((g) => g.reason === item.reason);
    if (group) group.items.push(item);
    else groups.push({ reason: item.reason, items: [item] });
  }

  return (
    <div
      className={cn(
        "mt-12 shadow-none ring-0 sm:mt-14",
        "-mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8",
      )}
    >
      <div className="mx-auto w-full max-w-7xl">
        <h2 className="text-xl font-semibold text-foreground sm:text-2xl">
          {t("storefront.productDetail.suggestionsTitle")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("storefront.productDetail.suggestionsSubtitle")}
        </p>
        <div className="mt-6 space-y-8">
          {groups.map((group) =>
            group.items.length === 1 &&
            group.reason.length > LONG_REASON_CHARS ? (
              <div
                key={group.items[0].key}
                className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_320px] sm:items-start"
              >
                <p className="text-sm leading-relaxed text-foreground">
                  {group.reason}
                </p>
                <ul>
                  <StorefrontProductCard
                    product={group.items[0].product}
                    priceTier={priceTier}
                    staticQueryString={staticQueryString}
                  />
                </ul>
              </div>
            ) : (
              <div key={group.items[0].key}>
                <p className="max-w-3xl text-sm leading-relaxed text-foreground">
                  {group.reason}
                </p>
                <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {group.items.map((item) => (
                    <StorefrontProductCard
                      key={item.key}
                      product={item.product}
                      priceTier={priceTier}
                      staticQueryString={staticQueryString}
                    />
                  ))}
                </ul>
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
}
