"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { parseSpecificationRows } from "@/lib/product-specs";
import {
  clearCompareSelection,
  removeCompareProduct,
  useCompareSelectionState,
} from "@/lib/store-compare";
import { stockBadgeClass } from "@/lib/storefront-stock";
import type { StorefrontCompareProduct } from "@/modules/catalog/storefront-products.service";
import { cn } from "@/utils/cn";
import { X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

function formatUsd(price: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(price);
}

/**
 * Vista de comparación (mejora 2026-12-12): foto, precio (resuelto por
 * el servidor según el nivel del visitante), disponibilidad y la tabla
 * de especificaciones lado a lado con SOLO los datos reales de cada
 * producto. El producto sin ficha muestra sus celdas vacías, sin
 * inventar nada. La selección vive en localStorage (lib/store-compare).
 */
export function StorefrontComparePage() {
  const { locale, t } = useI18n();
  const { ids: selection, ready: selectionReady } =
    useCompareSelectionState();
  const selectionKey = selection.join(",");
  const [products, setProducts] = useState<StorefrontCompareProduct[] | null>(
    null,
  );
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    // Sin hidratación no se decide nada: la selección parte de [] en el
    // primer render y declarar vacío ahí era el falso vacío al abrir
    // (corrección UX 2026-12-17).
    if (!selectionReady) return;
    if (selection.length === 0) {
      setProducts([]);
      return;
    }
    let cancelled = false;
    setLoadError(false);
    // Mientras se piden los datos se muestra «cargando», nunca el
    // estado vacío ni la tabla anterior.
    setProducts(null);
    fetch(`/api/comparar/productos?ids=${encodeURIComponent(selectionKey)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("compare fetch failed");
        const data = (await res.json()) as {
          products: StorefrontCompareProduct[];
        };
        if (!cancelled) {
          const loaded = data.products ?? [];
          // La selección guardada apunta a productos que ya no existen
          // o están inactivos: se limpia para que el vacío sea honesto
          // y no reaparezca en cada visita.
          if (loaded.length === 0) clearCompareSelection();
          setProducts(loaded);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProducts([]);
          setLoadError(true);
        }
      });
    return () => {
      cancelled = true;
    };
    // La selección manda: se vuelve a pedir cuando cambia la lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey, selectionReady]);

  const columns = useMemo(() => {
    if (!products) return [];
    return products.map((p) => {
      const primary = locale === "en" ? p.specifications_en : p.specifications;
      const fallback = locale === "en" ? p.specifications : p.specifications_en;
      let rows = parseSpecificationRows(primary);
      if (rows.length === 0) rows = parseSpecificationRows(fallback);
      return {
        product: p,
        name:
          locale === "en" && p.name_en && p.name_en.trim() !== ""
            ? p.name_en
            : p.name,
        brand:
          locale === "en" && p.brand_name_en && p.brand_name_en.trim() !== ""
            ? p.brand_name_en
            : p.brand_name,
        rows,
        valueByLabel: new Map(rows.map((r) => [r.label, r.value])),
      };
    });
  }, [products, locale]);

  const specLabels = useMemo(() => {
    const seen: string[] = [];
    for (const col of columns) {
      for (const row of col.rows) {
        if (!seen.includes(row.label)) seen.push(row.label);
      }
    }
    return seen;
  }, [columns]);

  const labelCell = "sticky left-0 z-10 bg-card px-2 py-2.5 text-left align-top text-[12px] font-medium text-muted-foreground [overflow-wrap:break-word] shadow-[1px_0_0_0_#d8d8d9] sm:px-3 sm:text-[13px]";
  const valueCell = "min-w-0 px-2 py-2.5 align-top text-[13px] text-foreground [overflow-wrap:break-word] sm:px-3 sm:text-sm";

  /**
   * Anchos deterministas de la tabla (corrección UX 2026-12-18, defecto
   * vivo de Jose con video): el layout automático anterior sumaba el
   * min-w-[220px] de cada producto más la columna de etiquetas a su
   * ancho de contenido, unos 620 px con solo 2 productos, así que en el
   * teléfono la tabla nacía desbordada, la primera columna quedaba
   * fuera de pantalla y los valores largos se montaban sobre la
   * columna vecina. Ahora la tabla es `table-fixed` con colgroup:
   * con 1-2 productos cabe completa en el ancho disponible (etiquetas
   * ~27 %, productos se reparten el resto) y con 3-4 pasa a un ancho
   * mínimo por columna con scroll horizontal controlado dentro de la
   * tarjeta y la columna de etiquetas fija (sticky) encima.
   */
  const productCount = columns.length;
  const fitsViewport = productCount <= 2;
  const labelColWidth = fitsViewport
    ? productCount === 1
      ? "30%"
      : "27%"
    : "104px";
  const productColWidth = fitsViewport
    ? `${(100 - parseFloat(labelColWidth)) / Math.max(productCount, 1)}%`
    : "168px";
  const tableMinWidth = fitsViewport
    ? undefined
    : 104 + productCount * 168;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:py-10">
      <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
        {t("storefront.compare.title")}
      </h1>

      {!selectionReady || products === null ? (
        <p className="mt-8 text-sm text-muted-foreground">
          {t("storefront.compare.loading")}
        </p>
      ) : loadError ? (
        <p className="mt-8 text-sm text-destructive">
          {t("storefront.compare.loadError")}
        </p>
      ) : columns.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-foreground">
            {t("storefront.compare.emptyTitle")}
          </h2>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            {t("storefront.compare.emptyText")}
          </p>
          <Link
            href="/products"
            className="mt-4 inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
          >
            {t("storefront.compare.browseProducts")}
          </Link>
        </div>
      ) : (
        <>
          {columns.length === 1 ? (
            <p className="mt-4 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
              {t("storefront.compare.needTwoText")}
            </p>
          ) : null}

          <div className="mt-6 overflow-x-auto overscroll-x-contain rounded-2xl border border-border bg-card shadow-sm">
            <table
              className="w-full table-fixed border-collapse"
              style={
                tableMinWidth ? { minWidth: `${tableMinWidth}px` } : undefined
              }
            >
              <colgroup>
                <col style={{ width: labelColWidth }} />
                {columns.map((col) => (
                  <col
                    key={col.product.id}
                    style={{ width: productColWidth }}
                  />
                ))}
              </colgroup>
              <thead>
                <tr className="border-b border-border">
                  <th className={cn(labelCell, "bg-card")} scope="col">
                    <span className="sr-only">
                      {t("storefront.compare.title")}
                    </span>
                  </th>
                  {columns.map((col) => (
                    <th
                      key={col.product.id}
                      scope="col"
                      className="min-w-0 px-2 py-3 align-top sm:px-3"
                    >
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => removeCompareProduct(col.product.id)}
                          aria-label={t(
                            "storefront.compare.removeAria",
                          ).replace("{name}", col.name)}
                          className="absolute right-0 top-0 inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                        >
                          <X className="h-4 w-4" aria-hidden />
                        </button>
                        {col.product.image_url ? (
                          <Image
                            src={col.product.image_url}
                            alt={col.name}
                            width={160}
                            height={160}
                            className="h-20 w-20 max-w-full rounded-xl object-cover sm:h-32 sm:w-32"
                          />
                        ) : null}
                        <Link
                          href={`/products/${col.product.slug}`}
                          className="mt-2 block pr-7 text-left transition hover:text-primary"
                        >
                          <span className="block text-[13px] font-semibold leading-snug text-foreground [overflow-wrap:break-word] sm:text-sm">
                            {col.name}
                          </span>
                          <span className="mt-1 block text-[12px] font-medium text-primary">
                            {t("storefront.compare.viewProduct")}
                          </span>
                        </Link>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border/60">
                  <th scope="row" className={labelCell}>
                    {t("storefront.compare.priceLabel")}
                  </th>
                  {columns.map((col) => (
                    <td
                      key={col.product.id}
                      className={cn(valueCell, "text-base font-bold text-primary")}
                    >
                      {formatUsd(col.product.unit_price)}
                    </td>
                  ))}
                </tr>
                <tr className="border-b border-border/60">
                  <th scope="row" className={labelCell}>
                    {t("storefront.compare.availabilityLabel")}
                  </th>
                  {columns.map((col) => {
                    const stockUi = stockBadgeClass(col.product.stock, locale);
                    return (
                      <td key={col.product.id} className={valueCell}>
                        <span
                          className={cn(
                            "inline-flex w-fit items-center rounded-full border px-2.5 py-0.5 text-[12px] font-medium leading-snug",
                            stockUi.cardLabelClassName,
                          )}
                        >
                          {stockUi.label}
                        </span>
                      </td>
                    );
                  })}
                </tr>
                <tr className="border-b border-border/60">
                  <th scope="row" className={labelCell}>
                    {t("storefront.compare.brandLabel")}
                  </th>
                  {columns.map((col) => (
                    <td key={col.product.id} className={valueCell}>
                      {col.brand ?? "—"}
                    </td>
                  ))}
                </tr>
                <tr className="border-b border-border">
                  <th scope="row" className={labelCell}>
                    {t("storefront.compare.skuLabel")}
                  </th>
                  {columns.map((col) => (
                    <td key={col.product.id} className={valueCell}>
                      {col.product.sku ?? "—"}
                    </td>
                  ))}
                </tr>
                {specLabels.length > 0 ? (
                  <tr className="border-b border-border bg-muted/40">
                    <th
                      scope="col"
                      colSpan={columns.length + 1}
                      className="px-3 py-2 text-left text-[13px] font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      {t("storefront.compare.specificationsLabel")}
                    </th>
                  </tr>
                ) : null}
                {specLabels.map((label) => (
                  <tr key={label} className="border-b border-border/50">
                    <th scope="row" className={labelCell}>
                      {label}
                    </th>
                    {columns.map((col) => (
                      <td key={col.product.id} className={valueCell}>
                        {col.valueByLabel.get(label) ?? (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                {columns.some((col) => col.rows.length === 0) ? (
                  <tr>
                    <th scope="row" className={labelCell}>
                      {t("storefront.compare.specificationsLabel")}
                    </th>
                    {columns.map((col) => (
                      <td key={col.product.id} className={valueCell}>
                        {col.rows.length === 0 ? (
                          <span className="text-muted-foreground">
                            {t("storefront.compare.noSpecSheet")}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
