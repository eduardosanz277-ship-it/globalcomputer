"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { cn } from "@/utils/cn";
import {
  storefrontVariantOptionDisplayValue,
  storefrontVariantOptionKeysInOrder,
  storefrontVariantOptionLabelKey,
  type StorefrontProductVariant,
} from "@/modules/catalog/storefront-product.shared";

type Props = {
  variants: StorefrontProductVariant[];
  selectedSku: string;
  onSelect: (variant: StorefrontProductVariant) => void;
};

/**
 * Selector de opciones de un producto configurable (kits): el cliente elige
 * cantidad de cámaras y disco duro, y la ficha actualiza precio y SKU.
 * Hermano del selector de color, pero aquí las opciones son variantes del
 * MISMO producto (filas de `product_variants`), no productos separados.
 *
 * Las opciones con un solo valor posible (el modelo de cámara del kit) se
 * muestran como dato fijo, no como selector.
 */
export function StorefrontVariantSelector({
  variants,
  selectedSku,
  onSelect,
}: Props) {
  const { t } = useI18n();
  if (variants.length < 2) return null;

  const selected =
    variants.find((v) => v.sku === selectedSku) ?? variants[0];
  const noHardDriveLabel = t("storefront.productDetail.variantNoHardDrive");

  const optionKeys = storefrontVariantOptionKeysInOrder(
    variants.reduce<Record<string, string>>(
      (acc, v) => ({ ...acc, ...v.option_values }),
      {},
    ),
  );

  const distinctValues = (key: string): string[] => {
    const seen: string[] = [];
    for (const variant of variants) {
      const value = variant.option_values[key];
      if (value && !seen.includes(value)) seen.push(value);
    }
    return seen;
  };

  /** Primera variante que coincide con la selección actual salvo en `key`. */
  const resolveSelection = (
    key: string,
    value: string,
  ): StorefrontProductVariant => {
    const target = { ...selected.option_values, [key]: value };
    return (
      variants.find((v) =>
        optionKeys.every((k) => v.option_values[k] === target[k]),
      ) ??
      variants.find((v) => v.option_values[key] === value) ??
      selected
    );
  };

  return (
    <div className="mt-5 space-y-4">
      {optionKeys.map((key) => {
        const labelKey = storefrontVariantOptionLabelKey(key);
        const label = labelKey ? t(labelKey) : key;
        const values = distinctValues(key);
        if (values.length === 0) return null;

        if (values.length === 1) {
          return (
            <p key={key} className="text-sm text-foreground">
              <span className="font-semibold">{label}:</span>{" "}
              {storefrontVariantOptionDisplayValue(
                key,
                values[0],
                noHardDriveLabel,
              )}
            </p>
          );
        }

        return (
          <div key={key}>
            <p className="text-sm text-foreground">
              <span className="font-semibold">{label}:</span>{" "}
              {storefrontVariantOptionDisplayValue(
                key,
                selected.option_values[key] ?? "",
                noHardDriveLabel,
              )}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {values.map((value) => {
                const isActive = selected.option_values[key] === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSelect(resolveSelection(key, value))}
                    className={cn(
                      "inline-flex items-center rounded-full px-3 py-1.5 text-sm transition-colors",
                      isActive
                        ? "border-2 border-primary bg-primary/5 font-medium text-foreground"
                        : "border border-border text-foreground hover:border-primary/60 hover:bg-muted/50",
                    )}
                  >
                    {storefrontVariantOptionDisplayValue(
                      key,
                      value,
                      noHardDriveLabel,
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
