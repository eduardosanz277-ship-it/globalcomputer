"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { inter } from "@/lib/fonts/inter";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  FilterX,
  ImageOff,
  Minus,
  Plus,
  Star,
  Info,
  UserRound,
  ZoomIn,
} from "lucide-react";
import Select from "react-select";
import { toast } from "react-toastify";
import { Button } from "@/components/ui/button";
import { ButtonPending } from "@/components/ui/button-pending";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { appSelectStyles } from "@/components/ui/react-select-app-styles";
import { SlideOver, SlideOverFooter } from "@/components/ui/slide-over";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { StoreQuantityStepper } from "@/components/store/StoreQuantityStepper";
import { CompareToggle } from "@/components/store/CompareToggle";
import { JudgemeReviewsSection } from "@/components/store/JudgemeReviewsSection";
import type { JudgemeProductReviews } from "@/lib/judgeme/types";
import { ProductTrustBar } from "@/components/store/ProductTrustBar";
import { ProductPaymentHoldNotice } from "@/components/store/ProductPaymentHoldNotice";
import { ProductCameShippingNote } from "@/components/store/ProductCameShippingNote";
import { ProductDeliveryEstimate } from "@/components/store/ProductDeliveryEstimate";
import { ProductStickyBuyBar } from "@/components/store/ProductStickyBuyBar";
import { StorefrontColorSelector } from "@/components/store/StorefrontColorSelector";
import { StorefrontVariantSelector } from "@/components/store/StorefrontVariantSelector";
import type { ProductColorVariantInfo } from "@/lib/product-color-variants";
import {
  PRODUCT_REVIEW_FORM_ID,
  ProductReviewForm,
} from "@/components/site/ProductReviewForm";
import { MetaViewContentTracker } from "@/components/analytics/MetaViewContentTracker";
import { trackMetaAddToCart } from "@/lib/analytics/meta-pixel";
import { gcCartAddProduct } from "@/lib/store-cart";
import {
  activeDiscountPercent,
  resolveStorefrontBasePrice,
  resolveStorefrontUnitPrice,
  type StorefrontPriceTier,
} from "@/lib/storefront-pricing";
import {
  hasPublishedRichHtml,
  resolveLocalizedRichHtml,
} from "@/lib/plainTextFromHtml";
import { stockBadgeClass } from "@/lib/storefront-stock";
import { parseSpecificationRows } from "@/lib/product-specs";
import { useI18n } from "@/components/i18n/I18nProvider";
import { formatClientError } from "@/lib/errors/format-client-error";
import {
  isNewFromCreatedAt,
  storefrontDefaultVariant,
  storefrontLocalizedText,
  storefrontPhotoConfigCameras,
  storefrontProductDisplayName,
} from "@/modules/catalog/storefront-product.shared";
import { SimilarProducts } from "@/components/SimilarProducts";
import { PurchaseSuggestions } from "@/components/store/PurchaseSuggestions";
import { RecentlyViewedRail } from "@/components/store/RecentlyViewedRail";
import { recordRecentlyViewed } from "@/lib/store-recently-viewed";
import type { PurchaseSuggestion } from "@/modules/catalog/storefront-suggestions.service";
import type { StorefrontProductDetail } from "@/modules/catalog/storefront-product-detail.service";
import type { StorefrontProduct } from "@/modules/catalog/storefront-product.shared";
import type { ProductReviewDetailListItem } from "@/modules/site/leave-review-data.service";
import { cn } from "@/utils/cn";
import { formatDateDdMmYyyyHhMm } from "@/utils/formatDateTime";
import { formatRelativeLastAccess } from "@/utils/formatRelativeLastAccess";
import { ProductDescriptionViewer } from "@/components/ProductDescriptionViewer";


function formatUsd(price: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(price);
}

type Props = {
  product: StorefrontProductDetail;
  priceTier: StorefrontPriceTier;
  initialProductReviews: ProductReviewDetailListItem[];
  similarProducts: StorefrontProduct[];
  accessoryProducts: StorefrontProduct[];
  purchaseSuggestions?: PurchaseSuggestion[];
  colorVariants?: ProductColorVariantInfo | null;
  /**
   * Árbol público cacheable `(pub)` (proyecto de caché de borde,
   * 2026-12-12): se reenvía a sugerencias y similares para que sus
   * tarjetas no lean `useSearchParams()` (bailout CSR que impide el
   * ISR). Sin la prop el comportamiento es el de siempre.
   */
  staticQueryString?: string;
  /**
   * Reseñas de Judge.me resueltas en servidor (integración headless,
   * 2026-12-12). null = Judge.me no respondió al resolver la ficha; el
   * bloque invita a reseñar sin afirmar conteos. Sin `judgemeProductId`
   * el bloque no se pinta (no hay forma de asociar el producto).
   */
  judgemeReviews?: JudgemeProductReviews | null;
  judgemeProductId?: number | null;
};

type ProductDescriptionCollapsibleProps = {
  description: string;
  /** Encabezado del acordeón (p. ej. Descripción o Especificaciones). */
  title?: string;
  /** Clase extra para el contenedor del contenido (p. ej. scroll horizontal en tablas anchas). */
  contentClassName?: string;
  /** Clase extra para el visor HTML (p. ej. tratamiento de tablas de especificaciones). */
  viewerClassName?: string;
};

const PRODUCT_REVIEWS_PAGE_SIZE_DESKTOP = 12;
const PRODUCT_REVIEWS_PAGE_SIZE_MOBILE_TABLET = 6;
const PRODUCT_REVIEWS_SELECT_WIDTH_CH = 28;

type ReviewDateSort = "newest" | "oldest" | "best_rating" | "worst_rating";
type ReviewRatingFilter = "all" | "5" | "4" | "3" | "2" | "1";
type ReviewDateSortOption = { value: ReviewDateSort; label: string };
type ReviewRatingOption = { value: ReviewRatingFilter; label: string };

const TABLE_LIKE_TOOLTIP_CLASS =
  "rounded-xl border border-border/60 bg-popover px-3 py-2 text-[11px] text-popover-foreground shadow-xl";

function formatSortSelectedLabel(
  prefix: string,
  option: ReviewDateSortOption,
): string {
  return `${prefix} ${option.label}`;
}

function formatRatingSelectedLabel(
  prefix: string,
  option: ReviewRatingOption,
): string {
  return `${prefix} ${option.label}`;
}

function formatReviewDate(
  value: string | Date | null | undefined,
  locale: "es" | "en",
): string {
  const relative = formatRelativeLastAccess(value, locale);
  if (relative != null) return relative;
  return formatDateDdMmYyyyHhMm(value, locale);
}

function StarRatingIcons({
  rating,
  ariaLabel,
}: {
  rating: number;
  ariaLabel: string;
}) {
  const r = Math.min(5, Math.max(0, Math.round(rating)));
  return (
    <div
      className="flex items-center gap-0.5 text-amber-500"
      aria-label={ariaLabel}
    >
      {Array.from({ length: r }).map((_, i) => (
        <Star key={i} className="h-4 w-4 fill-current" aria-hidden />
      ))}
    </div>
  );
}

function useResponsiveProductReviewsPageSize(): number {
  const [pageSize, setPageSize] = useState(
    PRODUCT_REVIEWS_PAGE_SIZE_MOBILE_TABLET,
  );

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const apply = () => {
      setPageSize(
        media.matches
          ? PRODUCT_REVIEWS_PAGE_SIZE_DESKTOP
          : PRODUCT_REVIEWS_PAGE_SIZE_MOBILE_TABLET,
      );
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  return pageSize;
}

function scrollToListStart(el: HTMLElement | null) {
  if (!el) return;
  /**
   * Header del sitio (medido en `--site-header-height`) + barra «Volver»
   * persistente de la ficha. En móvil (mejora 2026-12-12) la banda ya no
   * es pegajosa y el header se compacta al bajar, así que el offset real
   * es la altura del header en ese instante.
   */
  if (window.matchMedia("(max-width: 639.98px)").matches) {
    const header = document.querySelector("header");
    const mobileOffset = header ? header.offsetHeight : 105;
    const mobileTop = Math.max(
      0,
      el.getBoundingClientRect().top + window.scrollY - mobileOffset,
    );
    window.scrollTo({ top: mobileTop, behavior: "smooth" });
    return;
  }
  const headerPx = Number.parseFloat(
    window
      .getComputedStyle(document.documentElement)
      .getPropertyValue("--site-header-height"),
  );
  const stickyHeaderOffset = (Number.isFinite(headerPx) ? headerPx : 110) + 52;
  const top = Math.max(
    0,
    el.getBoundingClientRect().top + window.scrollY - stickyHeaderOffset,
  );
  window.scrollTo({ top, behavior: "smooth" });
}

function ProductReviewsSection({
  productName,
  rows,
  onOpenForm,
}: {
  productName: string;
  rows: ProductReviewDetailListItem[];
  onOpenForm: () => void;
}) {
  const { t, locale } = useI18n();
  const pageSize = useResponsiveProductReviewsPageSize();
  const [page, setPage] = useState(1);
  const listTopRef = useRef<HTMLElement | null>(null);
  const [dateSort, setDateSort] = useState<ReviewDateSort>("newest");
  const [ratingFilter, setRatingFilter] = useState<ReviewRatingFilter>("all");

  const reviewDateSortOptions: ReviewDateSortOption[] = [
    { value: "newest", label: t("storefront.productDetail.sortNewest") },
    { value: "oldest", label: t("storefront.productDetail.sortOldest") },
    { value: "best_rating", label: t("storefront.productDetail.sortBest") },
    { value: "worst_rating", label: t("storefront.productDetail.sortWorst") },
  ];

  const reviewRatingOptions: ReviewRatingOption[] = [
    { value: "all", label: t("storefront.productDetail.ratingAll") },
    {
      value: "5",
      label: t("storefront.productDetail.ratingStars").replace("{n}", "5"),
    },
    {
      value: "4",
      label: t("storefront.productDetail.ratingStars").replace("{n}", "4"),
    },
    {
      value: "3",
      label: t("storefront.productDetail.ratingStars").replace("{n}", "3"),
    },
    {
      value: "2",
      label: t("storefront.productDetail.ratingStars").replace("{n}", "2"),
    },
    { value: "1", label: t("storefront.productDetail.ratingStarOne") },
  ];

  const filteredAndSortedRows = [...rows]
    .filter((row) => {
      if (ratingFilter === "all") return true;
      return Math.round(row.rating) === Number(ratingFilter);
    })
    .sort((a, b) => {
      const dateA = new Date(a.createdAt).getTime();
      const dateB = new Date(b.createdAt).getTime();
      const safeA = Number.isNaN(dateA) ? 0 : dateA;
      const safeB = Number.isNaN(dateB) ? 0 : dateB;
      switch (dateSort) {
        case "oldest":
          return safeA - safeB;
        case "best_rating":
          return b.rating - a.rating;
        case "worst_rating":
          return a.rating - b.rating;
        case "newest":
        default:
          return safeB - safeA;
      }
    });

  const totalItems = filteredAndSortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;
  const pageRows = filteredAndSortedRows.slice(offset, offset + pageSize);

  useEffect(() => {
    setPage((p) => Math.min(p, totalPages));
  }, [totalPages]);

  useEffect(() => {
    setPage(1);
  }, [dateSort, ratingFilter, rows.length]);

  const clearFilters = () => {
    setDateSort("newest");
    setRatingFilter("all");
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    window.requestAnimationFrame(() => {
      scrollToListStart(listTopRef.current);
    });
  };

  return (
    <section
      ref={listTopRef}
      className="mt-10 rounded-xl border border-border/70 bg-card/80 p-4 sm:p-6 shadow-sm"
    >
      <div className="flex flex-col gap-4 border-b border-border/60 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            {t("storefront.productDetail.reviewsTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("storefront.productDetail.reviewsAbout").replace(
              "{name}",
              productName,
            )}
          </p>
        </div>
        {rows.length > 0 ? (
          <Button
            size="lg"
            className="h-11 w-full rounded-xl px-6 sm:w-auto"
            onClick={onOpenForm}
          >
            {t("storefront.productDetail.writeReview")}
          </Button>
        ) : null}
      </div>

      {rows.length === 0 ? null : (
        <TooltipProvider delayDuration={300} disableHoverableContent>
          <div className="mt-5 flex flex-wrap items-start gap-3 sm:items-center sm:gap-4">
            <div className="w-full min-w-0 sm:w-auto">
              <div
                className="min-w-0 flex-1 sm:flex-none"
                style={{
                  width: `${PRODUCT_REVIEWS_SELECT_WIDTH_CH}ch`,
                  maxWidth: "100%",
                }}
              >
                <Select<ReviewDateSortOption, false>
                  instanceId="product-detail-reviews-sort"
                  inputId="product-detail-reviews-sort"
                  aria-label={t("storefront.productDetail.reviewsSortAria")}
                  styles={appSelectStyles}
                  options={reviewDateSortOptions}
                  value={
                    reviewDateSortOptions.find(
                      (option) => option.value === dateSort,
                    ) ?? reviewDateSortOptions[0]
                  }
                  onChange={(option) => {
                    if (option) setDateSort(option.value);
                  }}
                  formatOptionLabel={(option, meta) =>
                    meta.context === "value"
                      ? formatSortSelectedLabel(
                          t("storefront.productDetail.reviewsSortPrefix"),
                          option,
                        )
                      : option.label
                  }
                  isClearable={false}
                  isSearchable={false}
                />
              </div>
            </div>
            <div className="w-full min-w-0 sm:w-auto">
              <div
                className="min-w-0 flex-1 sm:flex-none"
                style={{
                  width: `${PRODUCT_REVIEWS_SELECT_WIDTH_CH}ch`,
                  maxWidth: "100%",
                }}
              >
                <Select<ReviewRatingOption, false>
                  instanceId="product-detail-reviews-rating"
                  inputId="product-detail-reviews-rating"
                  aria-label={t("storefront.productDetail.reviewsRatingAria")}
                  styles={appSelectStyles}
                  options={reviewRatingOptions}
                  value={
                    reviewRatingOptions.find(
                      (option) => option.value === ratingFilter,
                    ) ?? reviewRatingOptions[0]
                  }
                  onChange={(option) => {
                    if (option) setRatingFilter(option.value);
                  }}
                  formatOptionLabel={(option, meta) =>
                    meta.context === "value"
                      ? formatRatingSelectedLabel(
                          t("storefront.productDetail.reviewsRatingPrefix"),
                          option,
                        )
                      : option.label
                  }
                  isClearable={false}
                  isSearchable={false}
                />
              </div>
            </div>
            {ratingFilter !== "all" ? (
              <div className="w-full sm:w-auto">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 w-auto justify-start gap-2 rounded-lg border-border/80 bg-card px-3 text-sm shadow-sm transition hover:bg-muted/50 sm:w-10 sm:px-0 sm:justify-center sm:gap-0"
                      onClick={clearFilters}
                      aria-label={t(
                        "storefront.productDetail.reviewsClearFilters",
                      )}
                    >
                      <FilterX className="h-4 w-4" aria-hidden />
                      <span className="sm:hidden">
                        {t("storefront.productDetail.reviewsClearFilters")}
                      </span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent
                    side="top"
                    align="center"
                    className={TABLE_LIKE_TOOLTIP_CLASS}
                  >
                    <span className="font-medium">
                      {t("storefront.productDetail.reviewsClearFilters")}
                    </span>
                  </TooltipContent>
                </Tooltip>
              </div>
            ) : null}
          </div>
        </TooltipProvider>
      )}

      {rows.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-border/60 bg-muted/70 px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            {t("storefront.productDetail.reviewsEmpty")}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={onOpenForm}
            className="mt-4 inline-flex h-11 shrink-0 rounded-2xl border-primary/30 bg-card px-5 font-semibold text-primary hover:bg-primary/5"
          >
            {t("storefront.productDetail.writeFirstReview")}
          </Button>
        </div>
      ) : filteredAndSortedRows.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-border/60 bg-muted/70 px-6 py-10 text-center text-sm text-muted-foreground">
          {t("storefront.productDetail.reviewsNoMatch")}{" "}
          <button
            type="button"
            onClick={clearFilters}
            className="font-semibold text-black underline underline-offset-2 hover:text-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2"
          >
            {t("storefront.productDetail.reviewsClearAll")}
          </button>
        </p>
      ) : (
        <>
          <ul className="mt-6 grid list-none gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {pageRows.map((row) => (
              <li key={row.id}>
                <article className="flex h-full flex-col rounded-3xl border border-border/50 bg-card p-5 shadow-soft sm:p-6">
                  <div className="flex items-center justify-between gap-3">
                    <StarRatingIcons
                      rating={row.rating}
                      ariaLabel={t(
                        "storefront.productDetail.starsAria",
                      ).replace(
                        "{n}",
                        String(
                          Math.min(5, Math.max(0, Math.round(row.rating))),
                        ),
                      )}
                    />
                    <CheckCircle2
                      className="h-5 w-5 shrink-0 text-primary"
                      aria-hidden
                    />
                  </div>
                  {row.comment ? (
                    <blockquote className="mt-4 flex-1 border-l-2 border-primary/35 pl-4 text-sm italic leading-relaxed text-muted-foreground">
                      {row.comment}
                    </blockquote>
                  ) : (
                    <p className="mt-4 flex-1 text-sm italic text-muted-foreground">
                      {t("storefront.productDetail.reviewsNoComment")}
                    </p>
                  )}
                  <p className="mt-5 text-sm font-semibold text-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <UserRound
                        className="h-4 w-4 text-primary/85"
                        aria-hidden
                      />
                      {row.reviewerLabel}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatReviewDate(row.createdAt, locale)}
                  </p>
                </article>
              </li>
            ))}
          </ul>

          {totalItems > pageSize ? (
            <nav
              className="mt-8 flex flex-col items-center justify-between gap-3 border-t border-border/70 pt-6 sm:flex-row"
              aria-label={t("storefront.productDetail.reviewsPaginationAria")}
            >
              <p className="text-sm text-muted-foreground">
                {t("storefront.productDetail.reviewsShowing")}{" "}
                <span className="tabular-nums text-foreground">
                  {offset + 1}–{Math.min(offset + pageSize, totalItems)}
                </span>{" "}
                {t("storefront.productDetail.reviewsOf")}{" "}
                <span className="tabular-nums text-foreground">
                  {totalItems}
                </span>
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  disabled={safePage <= 1}
                  onClick={() => handlePageChange(Math.max(1, safePage - 1))}
                >
                  <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden />
                  {t("storefront.productDetail.reviewsPrev")}
                </Button>
                <span className="min-w-[4.5rem] text-center text-sm tabular-nums text-muted-foreground">
                  {safePage} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  disabled={safePage >= totalPages}
                  onClick={() =>
                    handlePageChange(Math.min(totalPages, safePage + 1))
                  }
                >
                  {t("storefront.productDetail.reviewsNext")}
                  <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
                </Button>
              </div>
            </nav>
          ) : null}
        </>
      )}
    </section>
  );
}

const SPECS_HEADING_PATTERN =
  /especificaciones\s+t[ée]cnicas|technical\s+specifications/i;

/**
 * Algunas descripciones traen las especificaciones embebidas al final, tras
 * un encabezado «Especificaciones técnicas» / «Technical Specifications».
 * Se separan del cuerpo principal para mostrarlas en su propio acordeón y
 * que la descripción no repita la tabla.
 */
function splitEmbeddedSpecs(html: string | null): {
  main: string | null;
  specs: string | null;
} {
  if (!html) return { main: html, specs: null };
  const heading = SPECS_HEADING_PATTERN.exec(html);
  if (!heading) return { main: html, specs: null };

  const before = html.slice(0, heading.index);
  const blockStart = Math.max(
    before.lastIndexOf("<br"),
    before.lastIndexOf("<p"),
    before.lastIndexOf("<h1"),
    before.lastIndexOf("<h2"),
    before.lastIndexOf("<h3"),
    before.lastIndexOf("<h4"),
    before.lastIndexOf("<li"),
  );
  const cut = blockStart >= 0 ? blockStart : heading.index;
  const main = html
    .slice(0, cut)
    .replace(/(<br\s*\/?>\s*)+$/i, "")
    .trim();

  let specsPart = html.slice(cut);
  const inner = SPECS_HEADING_PATTERN.exec(specsPart);
  if (inner) {
    // El acordeón ya titula la sección: se quita el encabezado propio del
    // fragmento (y su viñeta «•» si la trae) junto con su salto de línea.
    let removeFrom = inner.index;
    const prefix = specsPart.slice(0, inner.index);
    const bulletAt = prefix.lastIndexOf("•");
    if (bulletAt >= 0 && /^[\s•·-]*$/.test(prefix.slice(bulletAt + 1))) {
      removeFrom = bulletAt;
    }
    const afterHeading = specsPart.slice(inner.index + inner[0].length);
    const lineEnd = /<br\s*\/?>|<\/p>|<\/h[1-4]>|<\/li>/i.exec(afterHeading);
    const body = lineEnd
      ? afterHeading.slice(lineEnd.index + lineEnd[0].length)
      : afterHeading;
    specsPart = (specsPart.slice(0, removeFrom) + body)
      .replace(/^(<br\s*\/?>\s*)+/i, "")
      .trim();
  }

  return {
    main: main || null,
    specs: hasPublishedRichHtml(specsPart) ? specsPart : null,
  };
}

type ProductSectionCollapsibleProps = {
  /** Encabezado del acordeón (p. ej. Descripción o Especificaciones). */
  title: string;
  /** Clase extra para el contenedor del contenido (p. ej. scroll horizontal en tablas anchas). */
  contentClassName?: string;
  children: ReactNode;
};

/**
 * Carcasa única de los acordeones de la ficha: encabezado con botón + / −,
 * cerrado por defecto y con la transición de despliegue compartida. La usan
 * Descripción, Especificaciones técnicas y Especificaciones destacadas para
 * que los tres bloques se vean y se comporten igual.
 */
function ProductSectionCollapsible({
  title,
  contentClassName,
  children,
}: ProductSectionCollapsibleProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const heading = title;

  return (
    <section className="overflow-hidden rounded-xl border border-border/70 bg-card/90 shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={
          open
            ? t("storefront.productDetail.collapseSection").replace(
                "{title}",
                heading,
              )
            : t("storefront.productDetail.expandSection").replace(
                "{title}",
                heading,
              )
        }
        className="flex w-full items-center justify-between gap-3 px-4 py-3 sm:py-4 text-left transition hover:bg-card/80"
      >
        <span className="text-base font-semibold uppercase tracking-wider text-muted-foreground">
          {heading}
        </span>
        {open ? (
          <Minus className="h-5 w-5 text-muted-foreground" aria-hidden />
        ) : (
          <Plus className="h-5 w-5 text-muted-foreground" aria-hidden />
        )}
      </button>

      <div
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <div
            className={cn(
              "border-t border-border/70 px-6 py-2",
              contentClassName,
            )}
          >
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}

function ProductDescriptionCollapsible({
  description,
  title,
  contentClassName,
  viewerClassName,
}: ProductDescriptionCollapsibleProps) {
  const { t } = useI18n();
  const heading = title ?? t("storefront.productDetail.descriptionTitle");

  return (
    <ProductSectionCollapsible title={heading} contentClassName={contentClassName}>
      <ProductDescriptionViewer
        descripcion={description}
        className={cn("[&>:last-child]:mb-0", viewerClassName)}
      />
    </ProductSectionCollapsible>
  );
}

export function StorefrontProductDetailView({
  product,
  priceTier,
  initialProductReviews,
  similarProducts,
  accessoryProducts,
  purchaseSuggestions = [],
  colorVariants,
  staticQueryString,
  judgemeReviews,
  judgemeProductId,
}: Props) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [activeIdx, setActiveIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  // Zoom real dentro del lightbox (observación de Jose, 2026-12-16: el
  // botón de zoom «no realizaba ninguna acción»): además de abrir la
  // vista ampliada, tocar la imagen dentro del lightbox alterna una
  // ampliación mayor (1.8x) con desplazamiento.
  const [lightboxZoomed, setLightboxZoomed] = useState(false);

  useEffect(() => {
    if (!lightboxOpen) setLightboxZoomed(false);
  }, [lightboxOpen]);

  useEffect(() => {
    setLightboxZoomed(false);
  }, [activeIdx]);
  const [cartQty, setCartQty] = useState(1);
  const [selectedVariantSku, setSelectedVariantSku] = useState<string | null>(
    null,
  );
  const [isAddingToCart, setIsAddingToCart] = useState(false);
  const [reviewPanelOpen, setReviewPanelOpen] = useState(false);
  const [reviewFormPending, setReviewFormPending] = useState(false);
  const images = product.images;
  const hasImages = images.length > 0;

  // Producto configurable (kits con opciones): la variante seleccionada
  // manda en precio visible, SKU visible y stock comprable. Sin variantes,
  // todo sigue como producto simple.
  const productVariants = product.variants ?? [];
  // Configuración de apertura = la de la foto principal (regla de Jose,
  // 2026-12-05): el precio base del producto refleja esa configuración y
  // `storefrontDefaultVariant` la localiza entre las variantes. Solo
  // cambia la preselección; ningún precio de variante se toca.
  const defaultVariant = storefrontDefaultVariant(
    product,
    productVariants,
    images[0]?.url ?? null,
  );
  const selectedVariant =
    productVariants.length > 0
      ? (productVariants.find((v) => v.sku === selectedVariantSku) ??
        defaultVariant ??
        productVariants[0])
      : null;
  const priceSource = selectedVariant
    ? {
        ...product,
        price_client: selectedVariant.price_client,
        price_business: selectedVariant.price_business,
      }
    : product;
  const effectiveStock =
    selectedVariant && selectedVariant.stock > 0
      ? selectedVariant.stock
      : product.stock;

  const pct = activeDiscountPercent(priceSource, priceTier);
  const listPrice = resolveStorefrontBasePrice(priceSource, priceTier);
  const sale = resolveStorefrontUnitPrice(priceSource, priceTier);
  const showCompare = pct > 0 && sale < listPrice;
  const stockUi = stockBadgeClass(effectiveStock, locale);
  const canBuy = effectiveStock > 0;
  const maxCartQty = Math.max(1, effectiveStock);
  const isNew = isNewFromCreatedAt(product.created_at);
  const rawDescriptionForLocale = resolveLocalizedRichHtml(
    locale,
    product.description,
    product.description_en,
  );
  // Las especificaciones viven en su columna propia; si una descripción las
  // trae embebidas al final, se separan para mostrarlas en su acordeón.
  const { main: descriptionMain, specs: embeddedSpecs } =
    splitEmbeddedSpecs(rawDescriptionForLocale);
  const descriptionForLocale = hasPublishedRichHtml(descriptionMain)
    ? descriptionMain
    : null;
  const hasDescription = Boolean(descriptionForLocale);
  const specsColumnForLocale = resolveLocalizedRichHtml(
    locale,
    product.specifications,
    product.specifications_en,
  );
  const specificationsForLocale = hasPublishedRichHtml(specsColumnForLocale)
    ? specsColumnForLocale
    : embeddedSpecs;
  const hasSpecifications = hasPublishedRichHtml(specificationsForLocale);
  // Acordeón propio de especificaciones, justo debajo del de descripción y
  // con su mismo patrón: cerrado por defecto, el cliente lo despliega.
  const specsCollapsible = hasSpecifications ? (
    <ProductDescriptionCollapsible
      description={specificationsForLocale ?? ""}
      title={t("storefront.productDetail.specsTab")}
      contentClassName="overflow-x-auto"
      viewerClassName="storefront-product-specs max-w-full break-words [&_img]:max-w-full"
    />
  ) : null;
  // Destacadas de la ficha (mejora 2026-12-12): resumen legible con las
  // primeras filas reales de la misma tabla. Desde el 2026-12-14 (orden de
  // Jose) usa el mismo acordeón que Descripción y Especificaciones
  // técnicas: nace plegado y se despliega al tocar el encabezado. La tabla
  // de filas queda idéntica, solo cambia la carcasa.
  const specHighlightRows = hasSpecifications
    ? parseSpecificationRows(specificationsForLocale).slice(0, 6)
    : [];
  const specHighlightsBlock =
    specHighlightRows.length >= 2 ? (
      <ProductSectionCollapsible
        title={t("storefront.productDetail.specsHighlightsTitle")}
      >
        <dl className="divide-y divide-border/50">
          {specHighlightRows.map((row, i) => (
            <div key={i} className="grid gap-0.5 py-2 sm:grid-cols-5 sm:gap-4">
              <dt className="text-sm text-muted-foreground sm:col-span-2">
                {row.label}
              </dt>
              <dd className="text-sm font-medium text-foreground sm:col-span-3">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </ProductSectionCollapsible>
    ) : null;
  const displayName = storefrontProductDisplayName(product, locale);
  const displayBrandName = storefrontLocalizedText(
    locale,
    product.brand_name,
    product.brand_name_en,
  )?.toUpperCase();
  const displayBrandTypeName = storefrontLocalizedText(
    locale,
    product.brand_type_name,
    product.brand_type_name_en,
  );

  useEffect(() => {
    setCartQty(1);
    setActiveIdx(0);
    // Apertura con configuración pedida (corrección UX 2026-12-17,
    // rondas 24-27): un enlace con `?v=<sku de variante>` (el que
    // genera la tarjeta del chat cuando el cliente pidió una
    // configuración exacta de kit) abre la ficha EN esa variante,
    // con su precio y su SKU, no en la configuración por defecto.
    // Un `v` que no sea variante de este producto se ignora y la
    // ficha abre como siempre. Se lee de `window.location` en el
    // efecto (nunca en el render) para no romper la hidratación:
    // el HTML del servidor sigue siendo el de la configuración
    // por defecto y el ajuste ocurre al montar.
    let initialVariantSku: string | null = null;
    if (typeof window !== "undefined") {
      const requested = new URLSearchParams(window.location.search).get(
        "v",
      );
      if (
        requested &&
        productVariants.some((variant) => variant.sku === requested)
      ) {
        initialVariantSku = requested;
      }
    }
    setSelectedVariantSku(initialVariantSku);
    // Solo al cambiar de producto: `productVariants` deriva del
    // mismo producto y no debe reiniciar la selección del cliente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  // Historial «Vistos recientemente» (mejora UX 2026-12-14,
  // ronda 2): cada ficha visitada se registra en el historial
  // local del visitante; el riel de abajo y el del carrito lo
  // leen para devolverle al cliente lo que ya comparó.
  useEffect(() => {
    recordRecentlyViewed(product.id);
  }, [product.id]);

  // Kits configurables: imagen compuesta por cantidad de cámaras.
  // Convención de datos (2026-11-29): las imágenes compuestas de cada kit
  // se registran en product_images con la cantidad en el nombre del
  // archivo, en cualquiera de las dos formas que usa el catálogo:
  // «…-camaras-<n>.png» o «…-real-<n>-camaras.png». La lectura la hace
  // `storefrontPhotoConfigCameras`, la MISMA función que usa la
  // preselección de variante por foto; antes este efecto buscaba solo la
  // primera forma con una regex local, el mapa quedaba vacío para la
  // mayoría de los kits y la foto no cambiaba al personalizar (bug
  // reportado por Jose, 2026-12-11). Las compuestas van anexadas al
  // final de la galería, sin alterar el orden de las demás.
  // Al cambiar la cantidad de cámaras en el configurador, la imagen
  // principal pasa a la compuesta de esa cantidad; si esa cantidad no
  // tiene compuesta, la galería normal queda como respaldo.
  const composedImageIndexByCameras = useMemo(() => {
    const map = new Map<string, number>();
    images.forEach((img, i) => {
      const n = storefrontPhotoConfigCameras(img.url);
      if (n != null) map.set(String(n), i);
    });
    return map;
  }, [images]);

  const selectedCameras = selectedVariant?.option_values?.cameras;

  useEffect(() => {
    if (!selectedCameras) return;
    const idx = composedImageIndexByCameras.get(String(selectedCameras));
    if (idx !== undefined) setActiveIdx(idx);
  }, [selectedCameras, composedImageIndexByCameras]);

  useEffect(() => {
    setCartQty((q) => Math.min(maxCartQty, Math.max(1, q)));
  }, [maxCartQty]);

  const imageCount = images.length;
  const canNavigateImages = imageCount > 1;

  const goToPrevImage = () => {
    if (!canNavigateImages) return;
    setActiveIdx((i) => (i === 0 ? imageCount - 1 : i - 1));
  };

  const goToNextImage = () => {
    if (!canNavigateImages) return;
    setActiveIdx((i) => (i === imageCount - 1 ? 0 : i + 1));
  };

  useEffect(() => {
    if (!lightboxOpen || !canNavigateImages) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setActiveIdx((i) => (i === 0 ? imageCount - 1 : i - 1));
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setActiveIdx((i) => (i === imageCount - 1 ? 0 : i + 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxOpen, canNavigateImages, imageCount]);

  // Galería deslizable (pedido de Jose, 2026-12-01): la pista horizontal
  // con snap foto a foto es la superficie principal. Al deslizar con el
  // dedo o arrastrar con el mouse, onScroll sincroniza activeIdx (y con
  // él la miniatura activa); cuando activeIdx cambia desde fuera
  // (miniaturas, flechas, imagen compuesta del configurador de kits), el
  // efecto desplaza la pista hasta esa foto. Un clic sin arrastre sigue
  // abriendo el lightbox.
  const galleryTrackRef = useRef<HTMLDivElement | null>(null);
  // Mientras dura un desplazamiento PROGRAMADO (miniaturas, flechas o el
  // configurador de kits), el onScroll de la pista NO debe reescribir
  // activeIdx con las posiciones intermedias de la animación: cada evento
  // intermedio volvía a disparar el efecto de scroll hacia esa posición
  // intermedia y el salto largo (p. ej. del montaje de 8 al de 32 cámaras)
  // se quedaba atrapado a mitad de camino (visto en producción local,
  // 2026-12-11). La bandera se levanta al llegar al destino, en
  // 'scrollend' o por un temporizador de seguridad.
  const galleryProgrammaticRef = useRef(false);
  const galleryProgrammaticTimerRef = useRef<number | null>(null);
  const galleryDragRef = useRef<{
    pointerId: number;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  } | null>(null);
  const suppressGalleryClickRef = useRef(false);

  const galleryIndexFromScroll = (el: HTMLDivElement) =>
    Math.max(
      0,
      Math.min(imageCount - 1, Math.round(el.scrollLeft / el.clientWidth)),
    );

  const handleGalleryScroll = () => {
    const el = galleryTrackRef.current;
    if (!el || el.clientWidth === 0) return;
    const idx = galleryIndexFromScroll(el);
    if (galleryProgrammaticRef.current) {
      // Desplazamiento programado en curso: solo se acepta la llegada al
      // destino; las posiciones intermedias no tocan activeIdx.
      if (idx === activeIdx) galleryProgrammaticRef.current = false;
      return;
    }
    setActiveIdx((current) => (current === idx ? current : idx));
  };

  useEffect(() => {
    const el = galleryTrackRef.current;
    if (!el || el.clientWidth === 0) return;
    if (Math.round(el.scrollLeft / el.clientWidth) !== activeIdx) {
      galleryProgrammaticRef.current = true;
      if (galleryProgrammaticTimerRef.current) {
        window.clearTimeout(galleryProgrammaticTimerRef.current);
      }
      galleryProgrammaticTimerRef.current = window.setTimeout(() => {
        galleryProgrammaticRef.current = false;
      }, 1500);
      el.scrollTo({ left: activeIdx * el.clientWidth, behavior: "smooth" });
    }
  }, [activeIdx]);

  useEffect(() => {
    const el = galleryTrackRef.current;
    if (!el) return;
    const onScrollEnd = () => {
      galleryProgrammaticRef.current = false;
    };
    el.addEventListener("scrollend", onScrollEnd);
    return () => el.removeEventListener("scrollend", onScrollEnd);
  }, []);

  const handleGalleryPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const el = galleryTrackRef.current;
    if (!el) return;
    // El usuario toma el control: cualquier desplazamiento programado
    // en curso deja de mandar sobre activeIdx.
    galleryProgrammaticRef.current = false;
    galleryDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      moved: false,
    };
    // Sin snap durante el arrastre para que el desplazamiento sea libre;
    // al soltar se restaura y la pista se ajusta a la foto más cercana.
    el.style.scrollSnapType = "none";
    // NO capturar el puntero aquí (bug del zoom, 2026-12-16): capturar el
    // puntero en el pointerdown retargeta el «click» resultante a la
    // pista y el botón de la foto nunca lo recibe, así que el lightbox
    // no abría con mouse en escritorio. La captura se toma solo cuando
    // el gesto ya es un arrastre real (ver handleGalleryPointerMove).
  };

  const handleGalleryPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = galleryDragRef.current;
    const el = galleryTrackRef.current;
    if (!drag || !el || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    if (Math.abs(dx) > 6 && !drag.moved) {
      drag.moved = true;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Sin captura el arrastre sigue funcionando dentro del elemento.
      }
    }
    if (drag.moved) {
      el.scrollLeft = drag.startScrollLeft - dx;
    }
  };

  const endGalleryDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = galleryDragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    galleryDragRef.current = null;
    const el = galleryTrackRef.current;
    if (el) el.style.scrollSnapType = "";
    if (drag.moved) {
      // El clic que sigue a un arrastre no debe abrir el lightbox.
      suppressGalleryClickRef.current = true;
      if (el && el.clientWidth > 0) {
        const idx = galleryIndexFromScroll(el);
        el.scrollTo({ left: idx * el.clientWidth, behavior: "smooth" });
      }
    }
  };

  const handleGallerySlideClick = () => {
    if (suppressGalleryClickRef.current) {
      suppressGalleryClickRef.current = false;
      return;
    }
    setLightboxOpen(true);
  };

  const brandSlug = product.brand_slug;
  const brandHref = `/brands/${brandSlug}`;
  const brandTypeHref =
    product.brand_type_id && product.brand_type_slug
      ? `${brandHref}/${product.brand_type_slug}`
      : null;

  const handleReviewSuccess = () => {
    setReviewPanelOpen(false);
    router.refresh();
  };

  return (
    <div className={cn(inter.className)}>
      <MetaViewContentTracker
        contentId={selectedVariant ? selectedVariant.sku : product.sku}
        contentName={displayName}
        value={sale}
      />
      <div className="grid w-full items-start gap-4 lg:grid-cols-[minmax(0,11fr)_minmax(0,9fr)] lg:gap-10">
        <div className="min-w-0 w-full space-y-5">
          <div
            className={cn(
              "grid gap-1 md:gap-3",
              hasImages &&
                canNavigateImages &&
                "md:grid-cols-[5rem_minmax(0,1fr)] md:items-stretch",
            )}
          >
            {/* Imagen principal: arriba en móvil; columna derecha desde md si hay galería */}
            <div
              className={cn(
                "min-w-0 max-md:order-1",
                hasImages &&
                  canNavigateImages &&
                  "md:col-start-2 md:row-start-1",
              )}
            >
              {hasImages ? (
                <div className="group/gallery relative w-full">
                  <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
                    <div
                      ref={galleryTrackRef}
                      onScroll={handleGalleryScroll}
                      onPointerDown={handleGalleryPointerDown}
                      onPointerMove={handleGalleryPointerMove}
                      onPointerUp={endGalleryDrag}
                      onPointerCancel={endGalleryDrag}
                      className="flex w-full snap-x snap-mandatory select-none overflow-x-auto rounded-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                      role="group"
                      aria-label={displayName}
                    >
                      {images.map((img, i) => (
                        <button
                          key={img.id}
                          type="button"
                          onClick={handleGallerySlideClick}
                          aria-haspopup="dialog"
                          aria-expanded={lightboxOpen}
                          aria-label={t(
                            "storefront.productDetail.zoomImageAria",
                          )}
                          className="group/slide relative aspect-square w-full shrink-0 snap-start snap-always overflow-hidden text-left ring-offset-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <Image
                            src={img.url}
                            alt={displayName}
                            fill
                            draggable={false}
                            className="object-cover object-center transition duration-300 ease-out group-hover/slide:scale-[1.02]"
                            sizes="(max-width: 768px) 100vw, (max-width: 1024px) 65vw, 50vw"
                            priority={i === 0}
                            fetchPriority={i === 0 ? "high" : undefined}
                          />
                          <div
                            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-gradient-to-t from-black/35 via-black/10 to-transparent opacity-0 transition-opacity duration-200 group-hover/slide:opacity-100"
                            aria-hidden
                          >
                            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-background/85 text-foreground shadow-lg ring-1 ring-white/25 backdrop-blur-md transition duration-200 group-hover/slide:scale-105 dark:bg-background/75 dark:ring-white/10">
                              <ZoomIn
                                className="h-7 w-7"
                                strokeWidth={1.5}
                                aria-hidden
                              />
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                    <DialogContent
                      className={cn(
                        "flex max-h-[90vh] w-full max-w-[min(90vw,1200px)] translate-x-[-50%] translate-y-[-50%] flex-col gap-0 overflow-y-auto border-0 bg-transparent p-0 shadow-none sm:rounded-none",
                        /* Botón cerrar (Radix): esquina superior derecha, más grande que el default */
                        "[&>button]:right-0 [&>button]:top-0 [&>button]:z-[70] [&>button]:flex [&>button]:h-8 [&>button]:w-8 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-border/50 [&>button]:bg-background/95 [&>button]:p-0 [&>button]:opacity-100 [&>button]:shadow-md [&>button]:ring-offset-0 [&>button>svg]:h-[1.125rem] [&>button>svg]:w-[1.125rem] sm:[&>button]:right-1 sm:[&>button]:top-1",
                      )}
                    >
                      <DialogTitle className="sr-only">
                        {t("storefront.productDetail.zoomImageTitle").replace(
                          "{name}",
                          displayName,
                        )}
                      </DialogTitle>
                      <div
                        className={cn(
                          "relative h-[min(85vh,90vw)] w-full min-h-[12rem]",
                          lightboxZoomed
                            ? "cursor-zoom-out overflow-auto"
                            : "cursor-zoom-in overflow-hidden",
                        )}
                        onClick={() => setLightboxZoomed((z) => !z)}
                        role="button"
                        aria-pressed={lightboxZoomed}
                        aria-label={t(
                          "storefront.productDetail.zoomImageAria",
                        )}
                      >
                        <div
                          className={cn(
                            "relative h-full w-full transition-transform duration-300 ease-out",
                            lightboxZoomed && "scale-[1.8]",
                          )}
                        >
                          <Image
                            src={images[activeIdx].url}
                            alt={displayName}
                            fill
                            className="object-contain"
                            sizes="90vw"
                            priority={lightboxOpen}
                          />
                        </div>
                        {canNavigateImages ? (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                goToPrevImage();
                              }}
                              className="absolute left-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border/60 bg-background/95 text-foreground shadow-md backdrop-blur-sm transition hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:left-4"
                              aria-label={t(
                                "storefront.productDetail.prevImageAria",
                              )}
                            >
                              <ChevronLeft
                                className="h-6 w-6"
                                strokeWidth={2}
                                aria-hidden
                              />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                goToNextImage();
                              }}
                              className="absolute right-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border/60 bg-background/95 text-foreground shadow-md backdrop-blur-sm transition hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:right-4"
                              aria-label={t(
                                "storefront.productDetail.nextImageAria",
                              )}
                            >
                              <ChevronRight
                                className="h-6 w-6"
                                strokeWidth={2}
                                aria-hidden
                              />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </DialogContent>
                  </Dialog>
                  {/* Botón de zoom explícito y siempre visible
                      (observación de Jose, 2026-12-16): fuera de la
                      pista de la galería, así que abre el lightbox
                      aunque el gesto no llegue al botón de la foto. */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxOpen(true);
                    }}
                    className="absolute right-3 top-3 z-20 inline-flex h-10 w-10 items-center justify-center rounded-full border border-border/60 bg-background/95 text-foreground shadow-md backdrop-blur-sm transition hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    aria-label={t("storefront.productDetail.zoomImageAria")}
                  >
                    <ZoomIn
                      className="h-5 w-5"
                      strokeWidth={2}
                      aria-hidden
                    />
                  </button>
                  {canNavigateImages ? (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          goToPrevImage();
                        }}
                        className="absolute left-2 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border/60 bg-background/95 text-foreground opacity-0 pointer-events-none shadow-md backdrop-blur-sm transition hover:bg-background focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary group-hover/gallery:pointer-events-auto group-hover/gallery:opacity-100 md:inline-flex sm:left-3"
                        aria-label={t("storefront.productDetail.prevImageAria")}
                      >
                        <ChevronLeft
                          className="h-5 w-5"
                          strokeWidth={2}
                          aria-hidden
                        />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          goToNextImage();
                        }}
                        className="absolute right-2 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border/60 bg-background/95 text-foreground opacity-0 pointer-events-none shadow-md backdrop-blur-sm transition hover:bg-background focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary group-hover/gallery:pointer-events-auto group-hover/gallery:opacity-100 md:inline-flex sm:right-3"
                        aria-label={t("storefront.productDetail.nextImageAria")}
                      >
                        <ChevronRight
                          className="h-5 w-5"
                          strokeWidth={2}
                          aria-hidden
                        />
                      </button>
                      <span
                        className="pointer-events-none absolute bottom-3 right-3 z-20 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium tabular-nums text-white backdrop-blur-sm"
                        aria-hidden
                      >
                        {activeIdx + 1} / {imageCount}
                      </span>
                    </>
                  ) : null}
                </div>
              ) : (
                <div className="relative aspect-square w-full">
                  <div
                    className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-2xl border border-border/70 bg-card/90 p-6 text-center text-muted-foreground shadow-sm"
                    role="img"
                    aria-label={t("storefront.card.imageMissingAria")}
                  >
                    <ImageOff
                      className="h-16 w-16 shrink-0 opacity-50"
                      strokeWidth={1.25}
                      aria-hidden
                    />
                    <span className="text-sm font-medium">
                      {t("storefront.card.imageMissingSr")}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {hasImages && canNavigateImages ? (
              <div
                className={cn(
                  "flex w-full min-w-0 gap-2",
                  "max-md:order-2 max-md:flex-row max-md:overflow-x-auto max-md:overflow-y-hidden max-md:overscroll-x-contain max-md:pb-1",
                  "md:col-start-1 md:row-start-1 md:h-full md:min-h-0 md:max-h-full md:flex-col md:overflow-x-hidden md:overflow-y-auto md:overscroll-y-contain md:pb-0",
                )}
              >
                {images.map((img, i) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setActiveIdx(i)}
                    className={cn(
                      "relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border-2 bg-muted/40 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                      i === activeIdx
                        ? "border-primary opacity-100"
                        : "border-transparent opacity-70 hover:opacity-100",
                    )}
                    aria-label={t(
                      "storefront.productDetail.viewImageAria",
                    ).replace("{n}", String(i + 1))}
                    aria-pressed={i === activeIdx}
                  >
                    <Image
                      src={img.url}
                      alt=""
                      fill
                      className="object-cover"
                      sizes="80px"
                    />
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {hasDescription ? (
            <div className="hidden lg:block">
              <ProductDescriptionCollapsible
                description={descriptionForLocale ?? ""}
              />
            </div>
          ) : null}

          {specHighlightsBlock ? (
            <div className="hidden lg:block">{specHighlightsBlock}</div>
          ) : null}

          {specsCollapsible ? (
            <div className="hidden lg:block">{specsCollapsible}</div>
          ) : null}
        </div>

        <div className="min-w-0 w-full space-y-6 lg:sticky lg:top-[calc(var(--site-header-height)+3.5rem)]">
          <div>
            {pct > 0 || isNew ? (
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {pct > 0 ? (
                  <span
                    className={cn(
                      inter.className,
                      "rounded-full bg-primary px-2 py-[2px] text-[11px] font-semibold tabular-nums text-white shadow-md ring-2 ring-white/25 sm:text-[12px]",
                    )}
                    aria-label={t("storefront.card.discountAria").replace(
                      "{pct}",
                      String(Math.round(pct)),
                    )}
                  >
                    −{Math.round(pct)}%
                  </span>
                ) : null}
                {isNew ? (
                  <span
                    className={cn(
                      inter.className,
                      "rounded-full bg-primary px-2 py-[2px] text-[11px] font-semibold text-white shadow-md ring-2 ring-white/25 sm:text-[12px]",
                    )}
                  >
                    {t("storefront.card.newBadge")}
                  </span>
                ) : null}
              </div>
            ) : null}
            <h1
              className={cn(
                pct > 0 || isNew ? "mt-2" : "mt-0",
                "text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-3xl",
              )}
            >
              {displayName}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 text-left text-[13px] font-medium leading-tight text-muted-foreground sm:text-sm">
              <Link href={brandHref} className="transition hover:text-primary">
                {displayBrandName}
              </Link>
              {displayBrandTypeName && displayBrandTypeName !== "—" ? (
                <>
                  <span
                    className="inline-block h-3 w-px shrink-0 bg-muted-foreground/55"
                    aria-hidden
                  />
                  {brandTypeHref ? (
                    <Link
                      href={brandTypeHref}
                      className="transition hover:text-primary"
                    >
                      {displayBrandTypeName}
                    </Link>
                  ) : (
                    <span>{displayBrandTypeName}</span>
                  )}
                </>
              ) : null}
            </p>
            <p className="mt-3 text-sm tabular-nums text-muted-foreground font-medium">
              {t("storefront.productDetail.skuLabel")}:{" "}
              <span className="text-foreground">
                {selectedVariant ? selectedVariant.sku : product.sku}
              </span>
            </p>
          </div>

          <div className="rounded-xl border border-border/70 bg-card/80 p-4 sm:p-6 shadow-sm backdrop-blur-sm">
            {showCompare ? (
              <div className="flex w-full flex-col gap-2">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  <span className="text-2xl font-bold tabular-nums leading-none text-primary">
                    {formatUsd(sale)}
                  </span>
                  <span className="text-lg tabular-nums text-muted-foreground line-through decoration-2 decoration-muted-foreground/70">
                    {formatUsd(listPrice)}
                  </span>
                </div>
                <span
                  className={cn(
                    "inline-flex w-fit max-w-full items-center rounded-full border px-2.5 py-0.5 text-left text-[12px] font-medium leading-snug sm:text-[13px]",
                    stockUi.cardLabelClassName,
                  )}
                >
                  {stockUi.label}
                </span>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <span className="text-2xl font-bold tabular-nums leading-none text-primary">
                  {formatUsd(sale)}
                </span>
                <span
                  className={cn(
                    "inline-flex w-fit max-w-full items-center rounded-full border px-2.5 py-0.5 text-left text-[12px] font-medium leading-snug sm:text-[13px]",
                    stockUi.cardLabelClassName,
                  )}
                >
                  {stockUi.label}
                </span>
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              {t("storefront.productDetail.priceByProfile").replace(
                "{tier}",
                priceTier === "business"
                  ? t("storefront.productDetail.priceTierBusiness")
                  : t("storefront.productDetail.priceTierClient"),
              )}
            </p>

            {/* Pago a plazos Shop Pay Installments (verificado activo en
                Shopify el 2026-12-13): línea discreta solo con precio
                visible de $50 o más, calculada del precio que la sesión
                ve (`sale` ya resuelve perfil y variante seleccionada). */}
            {sale >= 50 ? (
              <p className="mt-1.5 text-sm text-muted-foreground">
                {t("storefront.productDetail.shopPayInstallments").replace(
                  "{amount}",
                  formatUsd(sale / 4),
                )}
              </p>
            ) : null}

            {colorVariants ? (
              <StorefrontColorSelector info={colorVariants} />
            ) : null}

            {selectedVariant ? (
              <StorefrontVariantSelector
                variants={productVariants}
                selectedSku={selectedVariant.sku}
                onSelect={(variant) => setSelectedVariantSku(variant.sku)}
              />
            ) : null}

            <div
              className={cn(
                "mt-6 flex flex-col gap-3",
                "sm:flex-row sm:items-stretch sm:gap-3",
              )}
            >
              <StoreQuantityStepper
                value={cartQty}
                max={maxCartQty}
                disabled={!canBuy}
                className="sm:min-w-[7.25rem]"
                onChange={setCartQty}
              />

              <ButtonPending
                type="button"
                size="lg"
                disabled={!canBuy}
                pending={isAddingToCart}
                pendingLabel={t("storefront.card.addingPending")}
                skipMinWidth
                className="h-12 w-full rounded-xl text-base font-semibold shadow-sm sm:min-w-0 sm:flex-1"
                onClick={async () => {
                  if (!canBuy) {
                    toast.info(t("storefront.card.toastNoStock"));
                    return;
                  }
                  setIsAddingToCart(true);
                  try {
                    await new Promise((resolve) =>
                      window.setTimeout(resolve, 220),
                    );
                    await gcCartAddProduct(
                      product.id,
                      cartQty,
                      selectedVariant
                        ? {
                            sku: selectedVariant.sku,
                            options: selectedVariant.option_values,
                          }
                        : undefined,
                    );
                    trackMetaAddToCart({
                      contentId: selectedVariant
                        ? selectedVariant.sku
                        : product.sku,
                      contentName: displayName,
                      value: sale * cartQty,
                      numItems: cartQty,
                    });
                    setCartQty(1);
                  } catch (error) {
                    toast.error(
                      formatClientError(error, t, {
                        errorMessage: t("storefront.card.toastAddError"),
                      }),
                    );
                  } finally {
                    setIsAddingToCart(false);
                  }
                }}
              >
                {canBuy
                  ? t("storefront.card.addToCart")
                  : t("storefront.card.outOfStock")}
              </ButtonPending>
            </div>

            {/* Comparar el producto principal (corrección UX 2026-12-17:
                la ficha solo ofrecía «Comparar» en las tarjetas de
                similares y recientes, nunca en el producto que el
                cliente está viendo). */}
            <CompareToggle
              productId={product.id}
              className="mt-3 text-sm"
            />

            <ProductPaymentHoldNotice className="mt-3" />
            <ProductDeliveryEstimate className="mt-2" />
            <ProductCameShippingNote
              brandSlug={product.brand_slug}
              sku={selectedVariant ? selectedVariant.sku : product.sku}
              className="mt-2"
            />
          </div>

          <ProductTrustBar />

          {product.shipping_type === "non_standard" ? (
            <div
              role="status"
              className="rounded-xl border border-primary/25 border-l-[3px] border-l-primary bg-[color-mix(in_srgb,#357fd2_9%,white)] px-3.5 py-3 text-xs leading-relaxed shadow-sm"
            >
              <div className="flex items-start gap-1.5">
                <Info
                  className="mt-px h-3.5 w-3.5 shrink-0 text-primary"
                  strokeWidth={2.25}
                  aria-hidden
                />
                <div className="min-w-0 space-y-1.5">
                  <p className="font-semibold leading-snug break-words text-primary">
                    {t("storefront.productDetail.specialShippingTitle")}
                  </p>
                  <p className="leading-relaxed text-primary/85">
                    {t("storefront.productDetail.specialShippingDescription")}
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {product.manual_pdf_url ? (
            <a
              href={product.manual_pdf_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 rounded-xl border border-dashed border-primary/35 bg-primary/[0.04] px-5 py-4 text-sm font-medium text-primary transition hover:bg-primary/[0.08]"
            >
              <FileText className="h-5 w-5 shrink-0" strokeWidth={1.75} />
              <span>{t("storefront.productDetail.downloadManual")}</span>
            </a>
          ) : null}

          {hasDescription ? (
            <div className="lg:hidden">
              <ProductDescriptionCollapsible
                description={descriptionForLocale ?? ""}
              />
            </div>
          ) : null}

          {specHighlightsBlock ? (
            <div className="lg:hidden">{specHighlightsBlock}</div>
          ) : null}

          {specsCollapsible ? (
            <div className="lg:hidden">{specsCollapsible}</div>
          ) : null}

          {/*
            Sección ocultada temporalmente por solicitud.
            Para reactivar, descomentar este bloque.
          {charGroups.length > 0 ? (
            <section className="space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Especificaciones
              </h2>
              <div className="space-y-6">
                {charGroups.map(([general, rows]) => (
                  <div
                    key={general}
                    className="overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm"
                  >
                    <div className="border-b border-border/60 bg-muted/40 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {general}
                    </div>
                    <dl className="divide-y divide-border/50">
                      {rows.map((row) => (
                        <div
                          key={row.id}
                          className="grid gap-1 px-4 py-3 sm:grid-cols-5 sm:gap-4"
                        >
                          <dt className="text-sm text-muted-foreground sm:col-span-2">
                            {row.specificName}
                          </dt>
                          <dd className="text-sm font-medium text-foreground sm:col-span-3">
                            {row.value?.trim() ? row.value : "—"}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          */}
        </div>
      </div>
      {purchaseSuggestions.length > 0 ? (
        <PurchaseSuggestions
          suggestions={purchaseSuggestions}
          priceTier={priceTier}
          staticQueryString={staticQueryString}
          selectedCameras={
            selectedCameras ? Number.parseInt(selectedCameras, 10) : null
          }
        />
      ) : null}
      {accessoryProducts.filter(
        (a) =>
          !purchaseSuggestions.some(
            (s) => s.kind !== "poe-switch" && s.product.id === a.id,
          ),
      ).length > 0 ? (
        <div
          className={cn(
            "mt-12 bg-[rgb(229,231,235)] shadow-none ring-0 sm:mt-14",
            "-mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8",
          )}
        >
          <SimilarProducts
            staticQueryString={staticQueryString}
            products={accessoryProducts.filter(
              (a) =>
                !purchaseSuggestions.some(
                  (s) => s.kind !== "poe-switch" && s.product.id === a.id,
                ),
            )}
            priceTier={priceTier}
            title={t("storefront.productDetail.accessoriesTitle")}
            subtitle={t("storefront.productDetail.accessoriesSubtitle")}
          />
        </div>
      ) : null}
      {similarProducts.length > 0 ? (
        <div
          className={cn(
            "mt-12 bg-[rgb(229,231,235)] shadow-none ring-0 sm:mt-14",
            "-mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8",
          )}
        >
          <SimilarProducts
            staticQueryString={staticQueryString}
            productId={product.id}
            categoriaId={product.category_id}
            subcategoryId={product.subcategory_id}
            marcaId={product.brand_id}
            tipoProductoId={product.brand_type_id}
            precio={product.price_client}
            products={similarProducts}
            priceTier={priceTier}
          />
        </div>
      ) : null}
      <RecentlyViewedRail
        excludeId={product.id}
        priceTier={priceTier}
        staticQueryString={staticQueryString}
      />
      <JudgemeReviewsSection
        data={judgemeReviews ?? null}
        shopifyProductId={judgemeProductId ?? null}
        sku={product.sku}
      />
      <ProductReviewsSection
        productName={displayName}
        rows={initialProductReviews}
        onOpenForm={() => setReviewPanelOpen(true)}
      />
      <SlideOver
        open={reviewPanelOpen}
        onClose={() => setReviewPanelOpen(false)}
        title={t("storefront.productDetail.reviewPanelTitle")}
        description={
          <>
            {t("storefront.productDetail.reviewPanelDescription")
              .split("{name}")
              .map((part, index, parts) =>
                index < parts.length - 1 ? (
                  <span key={index}>
                    {part}
                    <span className="font-medium text-foreground">
                      {displayName}
                    </span>
                  </span>
                ) : (
                  <span key={index}>{part}</span>
                ),
              )}
          </>
        }
        panelClassName="lg:max-w-[min(32rem,92vw)]"
        contentAriaLabel={t("storefront.productDetail.reviewPanelAria")}
        footer={
          <SlideOverFooter>
            <Button
              type="button"
              variant="outline"
              disabled={reviewFormPending}
              onClick={() => setReviewPanelOpen(false)}
            >
              {t("storefront.productDetail.reviewCancel")}
            </Button>
            <ButtonPending
              type="submit"
              form={PRODUCT_REVIEW_FORM_ID}
              pending={reviewFormPending}
              pendingLabel={t("storefront.productDetail.reviewSending")}
            >
              {t("storefront.productDetail.reviewSubmit")}
            </ButtonPending>
          </SlideOverFooter>
        }
      >
        <ProductReviewForm
          key={reviewPanelOpen ? "open" : "closed"}
          productId={product.id}
          productName={displayName}
          onSuccess={handleReviewSuccess}
          onPendingChange={setReviewFormPending}
        />
      </SlideOver>
      <ProductStickyBuyBar
        productId={product.id}
        productName={displayName}
        priceLabel={formatUsd(sale)}
        priceValue={sale}
        imageUrl={images[activeIdx]?.url ?? images[0]?.url ?? null}
        canBuy={canBuy}
        variant={
          selectedVariant
            ? {
                sku: selectedVariant.sku,
                options: selectedVariant.option_values,
              }
            : null
        }
      />
    </div>
  );
}
