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
        reason: t("storefront.productDetail.suggestPoeSwitch")
          .replace("{recorder}", tier.recorderModel)
          .replace("{ports}", String(tier.recorderPorts))
          .replace("{cameras}", String(selectedCameras))
          .replace("{deficit}", String(option.deficit))
          .replace("{switchPorts}", String(option.switchPorts))
          .replace("{budget}", fmt(option.switchBudgetW))
          .replace("{need}", fmt(option.needW))
          .replace("{watts}", fmt(s.cameraWatts))
          .replace("{camera}", s.cameraModel),
      });
    } else if (s.kind === "analog-psu") {
      if (selectedCameras == null) continue;
      const totalAmps = (selectedCameras * s.cameraWatts) / 12;
      if (selectedCameras > s.psuChannels || totalAmps > s.psuAmps) continue;
      rendered.push({
        key: `psu-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestAnalogPsu")
          .replace("{cameras}", String(selectedCameras))
          .replace("{camera}", s.cameraModel)
          .replace("{watts}", fmt(s.cameraWatts))
          .replace("{amps}", totalAmps.toFixed(2))
          .replace("{channels}", String(s.psuChannels))
          .replace("{psuAmps}", fmt(s.psuAmps)),
      });
    } else if (s.kind === "recorder-disk") {
      rendered.push({
        key: `disk-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestRecorderDisk")
          .replace("{bays}", String(s.bays))
          .replace("{max}", fmt(s.maxPerBayTB))
          .replace("{cap}", fmt(s.diskCapacityTB)),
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
        reason: t("storefront.productDetail.suggestUps")
          .replace("{recorder}", s.recorderModel)
          .replace("{watts}", fmt(s.consumptionW))
          .replace("{upsWatts}", fmt(s.upsWatts)),
      });
    } else if (s.kind === "mount") {
      rendered.push({
        key: `mount-${s.product.id}`,
        product: s.product,
        reason: t("storefront.productDetail.suggestMount"),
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
          {rendered.map((item) => (
            <div
              key={item.key}
              className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_320px] sm:items-start"
            >
              <p className="text-sm leading-relaxed text-foreground">
                {item.reason}
              </p>
              <ul>
                <StorefrontProductCard
                  product={item.product}
                  priceTier={priceTier}
                />
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
