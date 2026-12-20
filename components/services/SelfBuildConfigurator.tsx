"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { TurnstileInstance } from "@marsidev/react-turnstile";
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  Building2,
  Check,
  CheckCircle2,
  Compass,
  Home,
  Info,
  KeyRound,
  Loader2,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Search,
  SendHorizontal,
  Share2,
  ShoppingCart,
  Trash2,
  TriangleAlert,
  Video,
} from "lucide-react";
import { toast } from "react-toastify";
import { useI18n } from "@/components/i18n/I18nProvider";
import { TurnstileFit } from "@/components/site/TurnstileFit";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { measureOpenAiLeadCreated } from "@/lib/analytics/openai-pixel";
import { inter } from "@/lib/fonts/inter";
import { gcCartAddProduct } from "@/lib/store-cart";
import {
  SITE_BRAND_NAME,
  SITE_CONTACT_ADDRESS,
  SITE_CONTACT_PHONE_DISPLAY,
} from "@/lib/site";
import { cn } from "@/utils/cn";
import type { BuildSystemProduct } from "@/modules/catalog/build-system.service";
import type {
  ContactPropertyTypeValue,
} from "@/modules/site/contact-requests.schema";
import {
  isValidLeadEmail,
  isValidLeadName,
  isValidLeadPhone,
  stripUnsafeChars,
  submitServiceLead,
} from "@/components/services/service-lead";
import { CountStepper } from "@/components/services/ServiceDetailFields";
import {
  decideWizardPop,
  initWizardStepHistory,
  pushWizardStepEntry,
  readWizardStepMarker,
  registerWizardStepBack,
  replaceWizardStepEntry,
} from "@/lib/wizard-step-history";
import {
  SELF_BUILD_DISK_OPTIONS,
  SELF_BUILD_DRAFT_KEY,
  SELF_BUILD_MAX_ITEMS,
  SELF_BUILD_MAX_QTY,
  SELF_BUILD_SCREEN_SECTIONS,
  SELF_BUILD_STEP_SEARCH,
  SELF_BUILD_SYSTEM_ORDER,
  buildSelfBuildSteps,
  composeSelfBuildLead,
  composeSelfBuildShareText,
  createEmptySelfBuildDraft,
  diskLineName,
  diskOptionPrice,
  filterProductsForStep,
  formatMoney,
  looksLikeReference,
  parseSelfBuildDraft,
  quoteSheetRows,
  selfBuildCameraProgress,
  selfBuildCapacityWarning,
  selfBuildGrandTotal,
  serializeSelfBuildDraft,
  similarChannelDifference,
  type SelfBuildDiskLine,
  type SelfBuildItem,
  type SelfBuildPickStepId,
  type SelfBuildScreenId,
  type SelfBuildStepId,
  type SelfBuildSystem,
} from "@/components/services/self-build";

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

const INPUT_CLASS = cn(
  "h-11 w-full rounded-xl border border-border/80 bg-white px-3 py-2.5 text-sm shadow-sm transition",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-0",
  "placeholder:text-muted-foreground/70",
);
const TEXTAREA_CLASS = cn(
  "min-h-[84px] w-full resize-y rounded-xl border border-border/80 bg-white px-3 py-2.5 text-sm shadow-sm transition",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
  "placeholder:text-muted-foreground/70",
);
const ERROR_CLASS = "border-destructive focus-visible:ring-destructive/30";

/** Solo la hoja de cotización se ve al imprimir (patrón de visibilidad). */
const PRINT_CSS = `
@media print {
  @page { margin: 12mm; }
  body * { visibility: hidden !important; }
  #self-build-quote-sheet, #self-build-quote-sheet * { visibility: visible !important; }
  #self-build-quote-sheet {
    position: fixed !important; inset: 0 auto auto 0 !important;
    width: 100% !important; height: auto !important; overflow: visible !important;
  }
}
`;

/**
 * Textos de los pasos de la alarma por componentes (Jose,
 * 2026-12-17): la alarma se arma paso a paso como las cámaras,
 * un paso por componente con su buscador filtrado a ese
 * componente (el filtro vive en SELF_BUILD_STEP_SEARCH). El
 * panel abre la secuencia y no lleva nota de opcional: es el
 * cerebro del sistema; los demás pasos sí, como el de
 * accesorios de cámaras.
 */
const ALARM_STEP_TEXT_KEYS: Partial<
  Record<SelfBuildStepId, { title: string; description: string }>
> = {
  "alarm-panel": {
    title: "servicePage.selfBuild.steps.alarmPanelTitle",
    description: "servicePage.selfBuild.steps.alarmPanelDescription",
  },
  "alarm-contacts": {
    title: "servicePage.selfBuild.steps.alarmContactsTitle",
    description: "servicePage.selfBuild.steps.alarmContactsDescription",
  },
  "alarm-motion": {
    title: "servicePage.selfBuild.steps.alarmMotionTitle",
    description: "servicePage.selfBuild.steps.alarmMotionDescription",
  },
  "alarm-smoke": {
    title: "servicePage.selfBuild.steps.alarmSmokeTitle",
    description: "servicePage.selfBuild.steps.alarmSmokeDescription",
  },
  "alarm-flood": {
    title: "servicePage.selfBuild.steps.alarmFloodTitle",
    description: "servicePage.selfBuild.steps.alarmFloodDescription",
  },
  "alarm-glass": {
    title: "servicePage.selfBuild.steps.alarmGlassTitle",
    description: "servicePage.selfBuild.steps.alarmGlassDescription",
  },
  "alarm-keypad": {
    title: "servicePage.selfBuild.steps.alarmKeypadTitle",
    description: "servicePage.selfBuild.steps.alarmKeypadDescription",
  },
  "alarm-siren-indoor": {
    title: "servicePage.selfBuild.steps.alarmSirenIndoorTitle",
    description: "servicePage.selfBuild.steps.alarmSirenIndoorDescription",
  },
  "alarm-siren-outdoor": {
    title: "servicePage.selfBuild.steps.alarmSirenOutdoorTitle",
    description: "servicePage.selfBuild.steps.alarmSirenOutdoorDescription",
  },
  "alarm-other": {
    title: "servicePage.selfBuild.steps.alarmOtherTitle",
    description: "servicePage.selfBuild.steps.alarmOtherDescription",
  },
};

/**
 * Textos de los pasos del control de acceso por componentes
 * (Jose, 2026-12-17): el acceso se arma paso a paso como las
 * cámaras y la alarma, un paso por componente con su buscador
 * filtrado a ese componente (el filtro vive en
 * SELF_BUILD_STEP_SEARCH). La controladora abre la secuencia y
 * no lleva nota de opcional: es el cerebro del sistema; los
 * demás pasos sí, como los de la alarma.
 */
const ACCESS_STEP_TEXT_KEYS: Partial<
  Record<SelfBuildStepId, { title: string; description: string }>
> = {
  "access-controller": {
    title: "servicePage.selfBuild.steps.accessControllerTitle",
    description: "servicePage.selfBuild.steps.accessControllerDescription",
  },
  "access-readers": {
    title: "servicePage.selfBuild.steps.accessReadersTitle",
    description: "servicePage.selfBuild.steps.accessReadersDescription",
  },
  "access-locks": {
    title: "servicePage.selfBuild.steps.accessLocksTitle",
    description: "servicePage.selfBuild.steps.accessLocksDescription",
  },
  "access-exit": {
    title: "servicePage.selfBuild.steps.accessExitTitle",
    description: "servicePage.selfBuild.steps.accessExitDescription",
  },
  "access-credentials": {
    title: "servicePage.selfBuild.steps.accessCredentialsTitle",
    description: "servicePage.selfBuild.steps.accessCredentialsDescription",
  },
  "access-intercom": {
    title: "servicePage.selfBuild.steps.accessIntercomTitle",
    description: "servicePage.selfBuild.steps.accessIntercomDescription",
  },
  "access-other": {
    title: "servicePage.selfBuild.steps.accessOtherTitle",
    description: "servicePage.selfBuild.steps.accessOtherDescription",
  },
};

type SearchState = {
  status: "idle" | "loading" | "error" | "done";
  query: string;
  exact: BuildSystemProduct | null;
  matches: BuildSystemProduct[];
  similars: BuildSystemProduct[];
};

const EMPTY_SEARCH: SearchState = {
  status: "idle",
  query: "",
  exact: null,
  matches: [],
  similars: [],
};

function itemKey(item: Pick<SelfBuildItem, "productId" | "variantSku">): string {
  return `${item.productId}::${item.variantSku ?? ""}`;
}

function toItem(
  product: BuildSystemProduct,
  similarTo?: string,
): SelfBuildItem {
  const item: SelfBuildItem = {
    productId: product.id,
    sku: product.defaultVariant?.sku ?? product.sku,
    name: product.name,
    brand: product.brand,
    family: product.family,
    unitPrice: product.price,
    qty: 1,
    imageUrl: product.imageUrl,
    channels: product.channels,
  };
  if (product.defaultVariant) {
    item.variantSku = product.defaultVariant.sku;
    if (Object.keys(product.defaultVariant.options).length > 0) {
      item.variantOptions = product.defaultVariant.options;
    }
  }
  if (similarTo) item.similarTo = similarTo;
  return item;
}

/* ------------------------- Tarjeta de producto ------------------------- */

function SelfBuildProductCard({
  product,
  inBuild,
  onAdd,
  onSetQty,
  similarTo,
  wantedChannels,
}: {
  product: BuildSystemProduct;
  inBuild: SelfBuildItem | undefined;
  onAdd: (product: BuildSystemProduct, similarTo?: string) => void;
  onSetQty: (key: string, value: string) => void;
  similarTo?: string;
  wantedChannels?: number | null;
}) {
  const { t } = useI18n();
  const key = itemKey({
    productId: product.id,
    variantSku: product.defaultVariant?.sku,
  });
  const outOfStock = product.stock <= 0;
  const canAddDirectly = !product.hasVariants || product.defaultVariant;
  const channelDiff = similarTo
    ? similarChannelDifference(
        { channels: wantedChannels ?? null },
        { channels: product.channels },
      )
    : null;
  return (
    <article className="flex gap-3 rounded-2xl border border-border/70 bg-white p-3 shadow-sm sm:gap-4 sm:p-4">
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[#f5f8fa] sm:h-24 sm:w-24">
        {product.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.imageUrl}
            alt={product.name}
            className="h-full w-full object-contain"
            loading="lazy"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-muted-foreground">
            <Package className="h-8 w-8" strokeWidth={1.5} aria-hidden />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
          {product.brand}
        </p>
        <h3 className="mt-0.5 line-clamp-2 text-sm font-semibold leading-snug text-foreground">
          <Link
            href={`/products/${product.slug}`}
            className="transition hover:text-primary"
          >
            {product.name}
          </Link>
        </h3>
        <p className="mt-0.5 font-mono text-xs text-muted-foreground">
          {product.defaultVariant?.sku ?? product.sku}
        </p>
        {product.defaultVariant ? (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("servicePage.selfBuild.search.defaultConfig")}
            {Object.values(product.defaultVariant.options).length > 0
              ? `: ${Object.values(product.defaultVariant.options).join(" · ")}`
              : ""}
          </p>
        ) : null}
        {channelDiff ? (
          <p className="mt-1 text-xs font-medium text-accent-foreground">
            {t("servicePage.selfBuild.search.channelsDifference")
              .replace("{similar}", String(channelDiff.similarChannels))
              .replace("{wanted}", String(channelDiff.wantedChannels))}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span
            className={cn(
              inter.className,
              "text-lg font-bold tabular-nums text-primary",
            )}
          >
            {formatMoney(product.price)}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
              outOfStock
                ? "bg-muted text-muted-foreground"
                : "bg-primary/10 text-primary",
            )}
          >
            {outOfStock ? null : (
              <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
            )}
            {outOfStock
              ? t("servicePage.selfBuild.search.outOfStock")
              : t("servicePage.selfBuild.search.inStock")}
          </span>
        </div>
        <div className="mt-2.5">
          {inBuild ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-bold text-primary">
                <CheckCircle2 className="h-4 w-4" aria-hidden />
                {t("servicePage.selfBuild.search.inYourBuild")} ×{inBuild.qty}
              </span>
              <div className="w-[190px] max-w-full [&>div]:max-w-full">
                <CountStepper
                  value={String(inBuild.qty)}
                  onChange={(v) => onSetQty(key, v)}
                  includeNotSure={false}
                  notSureLabel=""
                  lessLabel={t("servicePage.estimate.details.lessLabel")}
                  moreLabel={t("servicePage.estimate.details.moreLabel")}
                />
              </div>
            </div>
          ) : canAddDirectly ? (
            <Button
              type="button"
              onClick={() => onAdd(product, similarTo)}
              disabled={outOfStock}
              className="h-10 rounded-xl px-4 text-sm font-semibold"
            >
              <ShoppingCart className="mr-2 h-4 w-4" aria-hidden />
              {t("servicePage.selfBuild.search.add")}
            </Button>
          ) : (
            <Link
              href={`/products/${product.slug}`}
              className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-primary bg-white px-4 text-sm font-bold text-primary transition hover:bg-primary/[0.06]"
            >
              {t("servicePage.selfBuild.search.viewProduct")}
              <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

/* --------------------- Buscador por referencia del paso --------------------- */

/**
 * El buscador de UN paso de equipos: escribe la referencia, sale el
 * producto exacto con su precio público y se agrega con cantidad.
 * El ámbito y las familias vienen de SELF_BUILD_STEP_SEARCH (el
 * paso solo puede traer productos de lo suyo). La regla de la
 * versión similar es la de siempre: solo con la referencia exacta
 * ausente, con la nota visible de Jose y marcada como similar; sin
 * nada parecido, la salida «No lo encuentro, quiero que me lo
 * coticen» con la referencia escrita.
 */
function ReferenceSearchPanel({
  stepId,
  query,
  search,
  onQueryChange,
  onSearchChange,
  itemByKey,
  onAdd,
  onSetQty,
  onQuoteMissing,
}: {
  stepId: SelfBuildPickStepId;
  query: string;
  search: SearchState;
  onQueryChange: (value: string) => void;
  onSearchChange: (state: SearchState) => void;
  itemByKey: Map<string, SelfBuildItem>;
  onAdd: (product: BuildSystemProduct, similarTo?: string) => void;
  onSetQty: (key: string, value: string) => void;
  onQuoteMissing: (reference: string) => void;
}) {
  const { locale, t } = useI18n();
  const searchSeqRef = useRef(0);
  const searchRef = useRef(search);
  useEffect(() => {
    searchRef.current = search;
  });

  const runSearch = async (raw: string) => {
    const q = raw.trim();
    if (q.length < 2) {
      onSearchChange(EMPTY_SEARCH);
      return;
    }
    const seq = ++searchSeqRef.current;
    onSearchChange({ ...searchRef.current, status: "loading", query: q });
    try {
      const scope = SELF_BUILD_STEP_SEARCH[stepId].scope;
      const response = await fetch(
        `/api/build-system?mode=search&q=${encodeURIComponent(q)}&family=${scope}&locale=${locale}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        exact: BuildSystemProduct | null;
        matches: BuildSystemProduct[];
        similars: BuildSystemProduct[];
      };
      if (seq !== searchSeqRef.current) return;
      const exact = data.exact ?? null;
      onSearchChange({
        status: "done",
        query: q,
        exact:
          exact && filterProductsForStep([exact], stepId).length > 0
            ? exact
            : null,
        matches: filterProductsForStep(data.matches ?? [], stepId),
        similars: filterProductsForStep(data.similars ?? [], stepId),
      });
    } catch {
      if (seq !== searchSeqRef.current) return;
      onSearchChange({
        status: "error",
        query: q,
        exact: null,
        matches: [],
        similars: [],
      });
    }
  };

  const runSearchRef = useRef(runSearch);
  useEffect(() => {
    runSearchRef.current = runSearch;
  });

  // Búsqueda con debounce mientras escribe (la referencia manda).
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      onSearchChange(EMPTY_SEARCH);
      return;
    }
    const timer = setTimeout(() => {
      void runSearchRef.current(q);
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, locale]);

  const onSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    void runSearch(query);
  };

  const cardFor = (
    product: BuildSystemProduct,
    opts?: { similarTo?: string; wantedChannels?: number | null },
  ) => (
    <SelfBuildProductCard
      key={`${product.id}-${opts?.similarTo ?? "std"}`}
      product={product}
      inBuild={itemByKey.get(
        itemKey({
          productId: product.id,
          variantSku: product.defaultVariant?.sku,
        }),
      )}
      onAdd={onAdd}
      onSetQty={onSetQty}
      similarTo={opts?.similarTo}
      wantedChannels={opts?.wantedChannels}
    />
  );

  const similarBanner = (
    <div className="flex items-start gap-2.5 rounded-xl border border-secondary/50 bg-accent px-4 py-3 text-sm font-semibold leading-snug text-accent-foreground">
      <Info className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden />
      <p>{t("servicePage.selfBuild.search.similarNote")}</p>
    </div>
  );

  const quoteMissingButton = (reference: string) => (
    <button
      type="button"
      onClick={() => onQuoteMissing(reference)}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-primary bg-white px-5 text-sm font-bold text-primary transition hover:bg-primary/[0.06]"
    >
      <SendHorizontal className="h-4 w-4" aria-hidden />
      {t("servicePage.selfBuild.search.quoteMissing")}
    </button>
  );

  const referenceLike = looksLikeReference(search.query);
  const showMatchesAsSimilars =
    search.status === "done" &&
    !search.exact &&
    referenceLike &&
    search.matches.length > 0;
  const showNotFound =
    search.status === "done" &&
    !search.exact &&
    search.matches.length === 0 &&
    search.similars.length === 0;

  return (
    <div>
      <form onSubmit={onSearchSubmit}>
        <Label htmlFor={`self-build-search-${stepId}`}>
          {t("servicePage.selfBuild.search.label")}
        </Label>
        <div className="mt-2 flex gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              id={`self-build-search-${stepId}`}
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={t("servicePage.selfBuild.search.placeholder")}
              autoComplete="off"
              className={cn(INPUT_CLASS, "pl-9")}
            />
          </div>
          <Button
            type="submit"
            className="h-11 shrink-0 rounded-xl px-4 text-sm font-semibold"
          >
            {t("servicePage.selfBuild.search.button")}
          </Button>
        </div>
      </form>

      <div className="mt-4 space-y-3">
        {search.status === "loading" ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t("servicePage.selfBuild.search.searching")}
          </p>
        ) : null}
        {search.status === "error" ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t("servicePage.selfBuild.search.searchError")}
          </p>
        ) : null}

        {search.status === "done" && search.exact ? (
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-foreground">
              {t("servicePage.selfBuild.search.exactTitle")}
            </h3>
            {cardFor(search.exact)}
            {search.exact.stock <= 0 && search.similars.length > 0 ? (
              <div className="space-y-3 pt-1">
                {similarBanner}
                <h4 className="text-sm font-bold text-foreground">
                  {t("servicePage.selfBuild.search.similarTitle")}
                </h4>
                {search.similars.map((p) =>
                  cardFor(p, {
                    similarTo: search.exact?.sku,
                    wantedChannels: search.exact?.channels,
                  }),
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        {search.status === "done" &&
        !search.exact &&
        search.matches.length > 0 ? (
          <div className="space-y-3">
            {showMatchesAsSimilars ? (
              <>
                {similarBanner}
                <h3 className="text-sm font-bold text-foreground">
                  {t("servicePage.selfBuild.search.similarTitle")}
                </h3>
              </>
            ) : (
              <h3 className="text-sm font-bold text-foreground">
                {t("servicePage.selfBuild.search.resultsTitle")}
              </h3>
            )}
            {search.matches.map((p) =>
              cardFor(
                p,
                showMatchesAsSimilars
                  ? { similarTo: search.query }
                  : undefined,
              ),
            )}
            {showMatchesAsSimilars ? (
              <div>{quoteMissingButton(search.query)}</div>
            ) : null}
          </div>
        ) : null}

        {search.status === "done" &&
        search.exact &&
        search.matches.length > 0 ? (
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-foreground">
              {t("servicePage.selfBuild.search.resultsTitle")}
            </h3>
            {search.matches.map((p) => cardFor(p))}
          </div>
        ) : null}

        {search.status === "done" &&
        !search.exact &&
        search.matches.length === 0 &&
        search.similars.length > 0 ? (
          <div className="space-y-3">
            {similarBanner}
            <h3 className="text-sm font-bold text-foreground">
              {t("servicePage.selfBuild.search.similarTitle")}
            </h3>
            {search.similars.map((p) =>
              cardFor(p, { similarTo: search.query }),
            )}
            <div>{quoteMissingButton(search.query)}</div>
          </div>
        ) : null}

        {showNotFound ? (
          <div className="space-y-3 rounded-xl border border-border/70 bg-muted/40 px-4 py-4">
            <h3 className="text-sm font-bold text-foreground">
              {t("servicePage.selfBuild.search.notFoundTitle")}
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {t("servicePage.selfBuild.search.notFoundDescription")}
            </p>
            {quoteMissingButton(search.query)}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ------------- Productos visibles de una sección (2026-12-18) ------------- */

/**
 * Caché por sección e idioma de lo ya cargado: al volver atrás a
 * una pantalla, sus productos siguen ahí sin recargar ni perder el
 * «Ver más» ya desplegado.
 */
const stepBrowseCache = new Map<
  string,
  { products: BuildSystemProduct[]; total: number; page: number }
>();

/**
 * Los productos reales de una sección, visibles para escoger sin
 * buscar (rediseño de Jose, 2026-12-18: «Tipo formulario, cada
 * producto con el buscador al lado»; un paso que es solo un
 * buscador no cumple). Salen del mismo servicio y con el mismo
 * filtro que el buscador de la sección (modo `stepbrowse` de la
 * API), de 12 en 12 con «Ver más», y se agregan con la MISMA
 * tarjeta de siempre: botón directo y selector de cantidad en la
 * propia tarjeta, sin saltos de pantalla; lo agregado queda en
 * «Tu sistema» al momento.
 */
function StepBrowse({
  stepId,
  itemByKey,
  onAdd,
  onSetQty,
}: {
  stepId: SelfBuildPickStepId;
  itemByKey: Map<string, SelfBuildItem>;
  onAdd: (product: BuildSystemProduct) => void;
  onSetQty: (key: string, value: string) => void;
}) {
  const { locale, t } = useI18n();
  const cacheKey = `${locale}:${stepId}`;
  const cached = stepBrowseCache.get(cacheKey);
  const [products, setProducts] = useState<BuildSystemProduct[]>(
    cached?.products ?? [],
  );
  const [total, setTotal] = useState(cached?.total ?? 0);
  const [page, setPage] = useState(cached?.page ?? -1);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    cached ? "ready" : "loading",
  );
  const [loadingMore, setLoadingMore] = useState(false);

  const loadPage = async (nextPage: number) => {
    try {
      const params = new URLSearchParams({
        mode: "stepbrowse",
        step: stepId,
        page: String(nextPage),
        locale,
      });
      const response = await fetch(`/api/build-system?${params.toString()}`);
      if (!response.ok) throw new Error("stepbrowse");
      const data = (await response.json()) as {
        products?: BuildSystemProduct[];
        total?: number;
      };
      const incoming = data.products ?? [];
      setProducts((prev) => {
        const merged = nextPage === 0 ? incoming : [...prev, ...incoming];
        stepBrowseCache.set(cacheKey, {
          products: merged,
          total: data.total ?? merged.length,
          page: nextPage,
        });
        return merged;
      });
      setTotal(data.total ?? incoming.length);
      setPage(nextPage);
      setStatus("ready");
    } catch {
      setStatus((prev) => (products.length > 0 ? prev : "error"));
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (!stepBrowseCache.has(cacheKey)) {
      void loadPage(0);
    }
    // Solo al montar la sección: la caché manda en las vueltas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold text-foreground">
          {t("servicePage.selfBuild.sectionBrowse.title")}
        </h4>
        {status === "ready" && total > 0 ? (
          <p className="text-xs font-medium text-muted-foreground">
            {t("servicePage.selfBuild.sectionBrowse.count").replace(
              "{count}",
              String(total),
            )}
          </p>
        ) : null}
      </div>
      {status === "loading" ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {t("servicePage.selfBuild.sectionBrowse.loading")}
        </p>
      ) : null}
      {status === "error" ? (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive">
          {t("servicePage.selfBuild.sectionBrowse.error")}
        </p>
      ) : null}
      {status === "ready" && products.length === 0 ? (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {t("servicePage.selfBuild.sectionBrowse.empty")}
        </p>
      ) : null}
      {products.length > 0 ? (
        <div className="mt-3 space-y-3">
          {products.map((product) => (
            <SelfBuildProductCard
              key={product.id}
              product={product}
              inBuild={itemByKey.get(
                itemKey({
                  productId: product.id,
                  variantSku: product.defaultVariant?.sku,
                }),
              )}
              onAdd={onAdd}
              onSetQty={onSetQty}
            />
          ))}
        </div>
      ) : null}
      {status === "ready" && products.length < total ? (
        <Button
          type="button"
          variant="outline"
          disabled={loadingMore}
          onClick={() => {
            setLoadingMore(true);
            void loadPage(page + 1);
          }}
          className="mt-4 h-11 w-full rounded-xl text-sm font-semibold"
        >
          {loadingMore ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
          ) : null}
          {t("servicePage.selfBuild.sectionBrowse.more")}
        </Button>
      ) : null}
    </div>
  );
}

/* --------------------------- El flujo por pasos --------------------------- */

/**
 * La vía «Ya sé lo que necesito» como flujo GUIADO POR PASOS
 * (reconstrucción pedida por Jose el 2026-12-16 23:04, tras entrar
 * él mismo a la primera versión y rechazarla: «debo escoger igual
 * que el otro botón: negocio/casa, cantidad de cámaras,
 * referencias, luego almacenamiento, NVR, etc.»; y 23:07: «Lo
 * quiero parecido a este [el asistente guiado], pero que se puedan
 * buscar por referencia»). Este componente es HERMANO del asistente
 * `BuildSystemWizard`: misma tarjeta de paso, misma barra de
 * progreso, misma barra pegajosa Atrás / Empezar de nuevo /
 * Continuar con el mismo tamaño de botón, mismas tarjetas de
 * opción y la misma integración de pasos con el historial
 * (lib/wizard-step-history). La diferencia es el contenido de los
 * pasos de equipos: en vez de opciones genéricas, el cliente busca
 * por referencia y agrega el producto exacto del catálogo.
 *
 * El motor es el de la primera versión, sin cambios: búsqueda por
 * referencia contra el catálogo real (solo precio público), regla
 * de la versión similar, discos por capacidad con la tabla de
 * Jose, total en vivo, y las dos salidas (comprar solo los equipos
 * o cotizar la instalación con el formulario completo, el registro
 * de cliente y el historial de presupuestos).
 */
export function SelfBuildConfigurator() {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const router = useRouter();

  const [hydrated, setHydrated] = useState(false);
  const [gatePassed, setGatePassed] = useState(false);
  const [items, setItems] = useState<SelfBuildItem[]>([]);
  const [disks, setDisks] = useState<SelfBuildDiskLine[]>([]);

  /* Estado del flujo guiado. */
  const [stepIndex, setStepIndex] = useState(0);
  const [placeChosen, setPlaceChosen] = useState(false);
  const [systems, setSystems] = useState<SelfBuildSystem[]>([]);
  const [systemsError, setSystemsError] = useState(false);
  const [cameraCount, setCameraCount] = useState<number | null>(null);
  const [cameraCountSkipped, setCameraCountSkipped] = useState(false);
  const [storageChoice, setStorageChoice] = useState<"none" | "have" | null>(
    null,
  );

  /* Buscadores por paso: cada paso de equipos guarda su búsqueda. */
  const [queries, setQueries] = useState<
    Partial<Record<SelfBuildPickStepId, string>>
  >({});
  const [searches, setSearches] = useState<
    Partial<Record<SelfBuildPickStepId, SearchState>>
  >({});

  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteMode, setQuoteMode] = useState<"install" | "reference">("install");
  const [missingRef, setMissingRef] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [propertyType, setPropertyType] =
    useState<ContactPropertyTypeValue>("residencial");
  const [message, setMessage] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [formErrors, setFormErrors] = useState<
    Partial<Record<"name" | "phone" | "email" | "city", string>>
  >({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [buying, setBuying] = useState(false);
  /**
   * Registro del cliente con el envío (objetivo de Jose, 2026-12-16
   * 22:03): la casilla va visible y con su lenguaje claro; si está
   * marcada, tras guardar el lead se crea la cuenta de cliente con
   * la maquinaria existente del sitio (ver el servicio
   * register-quote-client) usando un token NUEVO de Turnstile.
   */
  const [createAccount, setCreateAccount] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [registrationResult, setRegistrationResult] = useState<
    null | "created" | "exists" | "failed"
  >(null);
  const pendingRegistrationRef = useRef(false);
  const registrationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const [confirmingStartOver, setConfirmingStartOver] = useState(false);
  const startOverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileInstance>(null);
  const [turnstileEpoch, setTurnstileEpoch] = useState(0);
  const [turnstileFailed, setTurnstileFailed] = useState(false);
  const [turnstileNotice, setTurnstileNotice] = useState(false);
  const sendRequestedRef = useRef(false);
  const turnstileBoxRef = useRef<HTMLDivElement>(null);
  const quoteRef = useRef<HTMLDivElement>(null);

  /* Integración de pasos con el historial (la misma del asistente). */
  const sentRef = useRef(false);
  const historyStepRef = useRef<number | null>(null);
  /**
   * Sello del último paso atrás ejecutado (corrección del 2026-12-19,
   * «un toque, un paso»): el botón propio y el «Volver» global que
   * delega aquí comparten esta guarda, para que un duplicado
   * fantasma del mismo gesto no baje dos pasos del flujo.
   */
  const lastStepBackAtRef = useRef(0);
  const stepBackOnce = () => {
    const now = Date.now();
    if (now - lastStepBackAtRef.current < 400) return;
    lastStepBackAtRef.current = now;
    window.history.back();
  };
  const flowPathRef = useRef<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const prevStepRef = useRef<number | null>(null);

  const retryTurnstile = () => {
    setTurnstileFailed(false);
    setTurnstileEpoch((epoch) => epoch + 1);
  };

  const steps = useMemo(() => buildSelfBuildSteps(systems), [systems]);
  const stepsRef = useRef(steps);
  stepsRef.current = steps;
  const totalSteps = steps.length;
  const currentStepIndex = Math.min(stepIndex, totalSteps - 1);
  const currentStep: SelfBuildScreenId = steps[currentStepIndex] ?? "place";

  /* ------------------------- Borrador persistente ------------------------- */
  useEffect(() => {
    let restoredStep = 0;
    let restoredSystems: SelfBuildSystem[] = [];
    try {
      const restored = parseSelfBuildDraft(
        window.sessionStorage.getItem(SELF_BUILD_DRAFT_KEY),
      );
      if (restored) {
        restoredStep = restored.stepIndex;
        restoredSystems = restored.systems;
        setItems(restored.items);
        setDisks(restored.disks);
        setGatePassed(restored.gatePassed);
        setStepIndex(restored.stepIndex);
        setPlaceChosen(restored.placeChosen);
        setSystems(restored.systems);
        setCameraCount(restored.cameraCount);
        setCameraCountSkipped(restored.cameraCountSkipped);
        setStorageChoice(restored.storageChoice);
        setName(restored.name);
        setPhone(restored.phone);
        setEmail(restored.email);
        setCity(restored.city);
        setPropertyType(restored.propertyType);
        setMessage(restored.message);
        setSmsConsent(restored.smsConsent);
      }
    } catch {
      // Sin almacenamiento: la vía sigue solo en memoria.
    }
    // El historial manda sobre el borrador si la entrada actual ya
    // trae marcador (vuelta con atrás/adelante o remontaje), igual
    // que en el asistente guiado.
    const stepCount = buildSelfBuildSteps(restoredSystems).length;
    const clamped = Math.min(restoredStep, stepCount - 1);
    flowPathRef.current = window.location.pathname;
    const adoptedStep = initWizardStepHistory(clamped);
    historyStepRef.current = adoptedStep;
    if (adoptedStep !== clamped) {
      setStepIndex(Math.min(adoptedStep, stepCount - 1));
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || sent) return;
    try {
      window.sessionStorage.setItem(
        SELF_BUILD_DRAFT_KEY,
        serializeSelfBuildDraft({
          items,
          disks,
          gatePassed,
          stepIndex,
          placeChosen,
          systems,
          cameraCount,
          cameraCountSkipped,
          storageChoice,
          name,
          phone,
          email,
          city,
          propertyType,
          message,
          smsConsent,
        }),
      );
    } catch {
      // Sin almacenamiento disponible: se sigue en memoria.
    }
  }, [
    hydrated,
    sent,
    items,
    disks,
    gatePassed,
    stepIndex,
    placeChosen,
    systems,
    cameraCount,
    cameraCountSkipped,
    storageChoice,
    name,
    phone,
    email,
    city,
    propertyType,
    message,
    smsConsent,
  ]);

  /* --------------------- Pasos e historial (como el asistente) --------------------- */

  // Cada cambio de paso empieza ARRIBA del flujo (la misma
  // corrección del asistente: la vista no hereda el scroll del paso
  // anterior). Al montar no se toca el scroll. La subida se
  // REAFIRMA en los frames siguientes, como en el asistente guiado:
  // cada paso es una entrada del historial y la restauración de
  // scroll del navegador puede reaplicar la posición guardada de
  // esa entrada DESPUÉS del primer `scrollIntoView`, dejando la
  // pantalla a media página con el comienzo del contenido bajo el
  // encabezado fijo (defecto vivo reportado por Jose el 2026-12-18:
  // del paso de sensores solo se leía el final de una frase). La
  // compensación contra la pila fija la pone el `scroll-padding-top`
  // global de la hoja de estilos: aquí no hace falta margen propio.
  useEffect(() => {
    if (!hydrated) return;
    if (prevStepRef.current === null) {
      prevStepRef.current = stepIndex;
      return;
    }
    if (prevStepRef.current === stepIndex) return;
    prevStepRef.current = stepIndex;
    const scrollToCardTop = () => {
      topRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
    };
    scrollToCardTop();
    const raf = requestAnimationFrame(scrollToCardTop);
    const timer = setTimeout(scrollToCardTop, 80);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [hydrated, stepIndex]);

  // Si los sistemas marcados cambian y la lista de pasos se acorta
  // (p. ej. desmarcar cámaras desde el paso 2), el índice se acota.
  useEffect(() => {
    if (stepIndex > totalSteps - 1) {
      const target = totalSteps - 1;
      replaceWizardStepEntry(target);
      historyStepRef.current = target;
      setStepIndex(target);
    }
  }, [stepIndex, totalSteps]);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const marker = readWizardStepMarker(event.state);
      const decision = decideWizardPop(marker, sentRef.current);
      if (decision.action === "adopt") {
        historyStepRef.current = decision.step;
        setStepIndex(
          Math.min(decision.step, stepsRef.current.length - 1),
        );
        return;
      }
      if (decision.action === "collapse") {
        historyStepRef.current = 0;
        try {
          window.history.go(decision.goDelta);
        } catch {
          /* Sin historial disponible: la pantalla de éxito se queda. */
        }
        return;
      }
      if (
        marker === null &&
        !sentRef.current &&
        flowPathRef.current !== null &&
        window.location.pathname === flowPathRef.current
      ) {
        historyStepRef.current = 0;
        setStepIndex(0);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // El botón global «Volver» delega su toque aquí mientras el flujo
  // va más allá de su primer paso (mismo registro del asistente).
  useEffect(() => {
    if (!hydrated || sent || stepIndex === 0) return;
    return registerWizardStepBack(() => {
      stepBackOnce();
    });
  }, [hydrated, sent, stepIndex]);

  const advanceTo = (nextStep: number) => {
    const target = Math.min(Math.max(nextStep, 0), totalSteps - 1);
    if (target === stepIndex) return;
    pushWizardStepEntry(target);
    historyStepRef.current = target;
    setStepIndex(target);
  };

  const canContinue = (): boolean => {
    switch (currentStep) {
      case "place":
        return placeChosen;
      case "systems":
        return systems.length > 0;
      default:
        return true;
    }
  };

  const goNext = () => {
    if (currentStep === "systems" && systems.length === 0) {
      setSystemsError(true);
      return;
    }
    if (!canContinue()) return;
    advanceTo(stepIndex + 1);
  };

  const goBack = () => {
    if (stepIndex === 0) return;
    if (historyStepRef.current === stepIndex) {
      stepBackOnce();
      return;
    }
    const target = stepIndex - 1;
    replaceWizardStepEntry(target);
    historyStepRef.current = target;
    setStepIndex(target);
  };

  const jumpToSummary = () => {
    advanceTo(totalSteps - 1);
  };

  const toggleSystem = (value: SelfBuildSystem) => {
    setSystemsError(false);
    setSystems((prev) => {
      const next = prev.includes(value)
        ? prev.filter((s) => s !== value)
        : [...prev, value];
      return [...next].sort(
        (a, b) =>
          SELF_BUILD_SYSTEM_ORDER.indexOf(a) -
          SELF_BUILD_SYSTEM_ORDER.indexOf(b),
      );
    });
  };

  /* ------------------------------ La lista ------------------------------ */
  const total = useMemo(
    () => selfBuildGrandTotal(items, disks),
    [items, disks],
  );
  const capacityWarning = useMemo(
    () => selfBuildCapacityWarning(items),
    [items],
  );
  const cameraProgress = useMemo(
    () => selfBuildCameraProgress(items, cameraCount),
    [items, cameraCount],
  );
  const itemByKey = useMemo(() => {
    const map = new Map<string, SelfBuildItem>();
    for (const item of items) map.set(itemKey(item), item);
    return map;
  }, [items]);

  const addProduct = (product: BuildSystemProduct, similarTo?: string) => {
    const candidate = toItem(product, similarTo);
    const key = itemKey(candidate);
    setItems((prev) => {
      const existing = prev.find((i) => itemKey(i) === key);
      if (existing) {
        return prev.map((i) =>
          itemKey(i) === key
            ? { ...i, qty: Math.min(SELF_BUILD_MAX_QTY, i.qty + 1) }
            : i,
        );
      }
      if (prev.length >= SELF_BUILD_MAX_ITEMS) {
        toast.error(
          en
            ? `You can add up to ${SELF_BUILD_MAX_ITEMS} different products.`
            : `Puedes agregar hasta ${SELF_BUILD_MAX_ITEMS} productos distintos.`,
        );
        return prev;
      }
      return [...prev, candidate];
    });
  };

  const setItemQty = (key: string, value: string) => {
    const parsed = Number.parseInt(value, 10);
    setItems((prev) => {
      if (Number.isNaN(parsed) || parsed <= 0) {
        return prev.filter((i) => itemKey(i) !== key);
      }
      return prev.map((i) =>
        itemKey(i) === key
          ? { ...i, qty: Math.min(SELF_BUILD_MAX_QTY, parsed) }
          : i,
      );
    });
  };

  const removeItem = (key: string) => {
    setItems((prev) => prev.filter((i) => itemKey(i) !== key));
  };

  /* Discos por capacidad: líneas de cotización, no productos. */
  const addDisk = (tb: number) => {
    if (diskOptionPrice(tb) === null) return;
    setStorageChoice(null);
    setDisks((prev) => {
      const existing = prev.find((d) => d.tb === tb);
      if (existing) {
        return prev.map((d) =>
          d.tb === tb
            ? { ...d, qty: Math.min(SELF_BUILD_MAX_QTY, d.qty + 1) }
            : d,
        );
      }
      return [...prev, { tb, qty: 1 }];
    });
  };

  const setDiskQty = (tb: number, value: string) => {
    const parsed = Number.parseInt(value, 10);
    setDisks((prev) => {
      if (Number.isNaN(parsed) || parsed <= 0) {
        return prev.filter((d) => d.tb !== tb);
      }
      return prev.map((d) =>
        d.tb === tb ? { ...d, qty: Math.min(SELF_BUILD_MAX_QTY, parsed) } : d,
      );
    });
  };

  const removeDisk = (tb: number) => {
    setDisks((prev) => prev.filter((d) => d.tb !== tb));
  };

  /** Precios y stock del momento (al cotizar o comprar): los del catálogo mandan. */
  const refreshPrices = async (): Promise<SelfBuildItem[]> => {
    if (items.length === 0) return items;
    try {
      const ids = items.map((i) => i.productId).join(",");
      const response = await fetch(
        `/api/build-system?mode=refresh&ids=${encodeURIComponent(ids)}&locale=${locale}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        products: BuildSystemProduct[];
      };
      const fresh = new Map((data.products ?? []).map((p) => [p.id, p]));
      const updated = items.map((item) => {
        const product = fresh.get(item.productId);
        if (!product) return item;
        const variant = product.defaultVariant;
        return {
          ...item,
          unitPrice: variant ? variant.price : product.price,
          channels: product.channels,
        };
      });
      setItems(updated);
      return updated;
    } catch {
      return items;
    }
  };

  const startOver = () => {
    if (startOverTimerRef.current) {
      clearTimeout(startOverTimerRef.current);
      startOverTimerRef.current = null;
    }
    setConfirmingStartOver(false);
    sendRequestedRef.current = false;
    sentRef.current = false;
    setSent(false);
    setIsSubmitting(false);
    const empty = createEmptySelfBuildDraft();
    setItems(empty.items);
    setDisks(empty.disks);
    setPlaceChosen(empty.placeChosen);
    setSystems(empty.systems);
    setSystemsError(false);
    setCameraCount(empty.cameraCount);
    setCameraCountSkipped(empty.cameraCountSkipped);
    setStorageChoice(empty.storageChoice);
    setQueries({});
    setSearches({});
    setName(empty.name);
    setPhone(empty.phone);
    setEmail(empty.email);
    setCity(empty.city);
    setPropertyType(empty.propertyType);
    setMessage(empty.message);
    setSmsConsent(empty.smsConsent);
    setFormErrors({});
    setQuoteOpen(false);
    setQuoteMode("install");
    setMissingRef("");
    setRegistrationResult(null);
    setTurnstileToken(null);
    setTurnstileFailed(false);
    setTurnstileNotice(false);
    setTurnstileEpoch((epoch) => epoch + 1);
    try {
      window.sessionStorage.removeItem(SELF_BUILD_DRAFT_KEY);
    } catch {
      // Sin almacenamiento: el reinicio en memoria manda.
    }
    // El historial se colapsa a la entrada base del flujo, como en
    // el asistente: las entradas de los pasos borrados no quedan
    // bajo la actual resucitando pasos de un flujo ya reiniciado.
    if (stepIndex > 0 && historyStepRef.current === stepIndex) {
      historyStepRef.current = 0;
      setStepIndex(0);
      try {
        window.history.go(-stepIndex);
      } catch {
        /* Sin historial disponible: el paso ya quedó en 1. */
      }
      return;
    }
    replaceWizardStepEntry(0);
    historyStepRef.current = 0;
    setStepIndex(0);
  };

  /** Confirmación en dos toques, el mismo patrón del asistente guiado. */
  const onStartOverTap = () => {
    if (!confirmingStartOver) {
      setConfirmingStartOver(true);
      if (startOverTimerRef.current) {
        clearTimeout(startOverTimerRef.current);
      }
      startOverTimerRef.current = setTimeout(() => {
        setConfirmingStartOver(false);
        startOverTimerRef.current = null;
      }, 10000);
      return;
    }
    startOver();
  };

  useEffect(() => {
    return () => {
      if (startOverTimerRef.current) {
        clearTimeout(startOverTimerRef.current);
        startOverTimerRef.current = null;
      }
    };
  }, []);

  /* ------------------------------ Salida: comprar ------------------------------ */
  const onBuy = async () => {
    if (buying || items.length === 0) return;
    setBuying(true);
    const current = await refreshPrices();
    let failed = false;
    for (const item of current) {
      try {
        await gcCartAddProduct(
          item.productId,
          item.qty,
          item.variantSku
            ? { sku: item.variantSku, options: item.variantOptions ?? {} }
            : undefined,
          { notifyAdded: false },
        );
      } catch {
        failed = true;
      }
    }
    setBuying(false);
    if (failed) {
      toast.error(t("servicePage.selfBuild.build.addedToCartError"));
      return;
    }
    if (disks.length > 0) {
      // Los discos NO entran al carrito (son por capacidad, sin
      // SKU): el cliente va al carrito con sus productos reales y
      // los discos se quedan en su lista, guardados en el
      // borrador, para confirmarlos con la cotización. El aviso
      // del resumen ya lo decía antes de comprar; este toast lo
      // repite en el momento de la compra.
      toast.warning(t("servicePage.selfBuild.build.diskNotInCart"));
      setItems([]);
      try {
        window.sessionStorage.setItem(
          SELF_BUILD_DRAFT_KEY,
          serializeSelfBuildDraft({
            items: [],
            disks,
            gatePassed,
            stepIndex,
            placeChosen,
            systems,
            cameraCount,
            cameraCountSkipped,
            storageChoice,
            name,
            phone,
            email,
            city,
            propertyType,
            message,
            smsConsent,
          }),
        );
      } catch {
        // Sin almacenamiento: los discos quedan solo en memoria.
      }
    } else {
      try {
        window.sessionStorage.removeItem(SELF_BUILD_DRAFT_KEY);
      } catch {
        // Sin almacenamiento: nada que limpiar.
      }
    }
    router.push("/cart");
  };

  /* ------------------------------ Salida: cotizar ------------------------------ */
  const openQuote = async (mode: "install" | "reference", reference = "") => {
    setQuoteMode(mode);
    setMissingRef(reference);
    // La cotización vive en el resumen: desde cualquier paso se
    // salta a él y el formulario se abre bajo la lista.
    if (currentStep !== "summary") {
      jumpToSummary();
    }
    setQuoteOpen(true);
    if (mode === "install") {
      await refreshPrices();
    }
    setTimeout(() => {
      quoteRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 380);
  };

  const validateQuote = (): boolean => {
    const next: typeof formErrors = {};
    if (!name.trim()) {
      next.name = t("servicePage.estimate.errors.nameRequired");
    } else if (!isValidLeadName(name)) {
      next.name = t("servicePage.estimate.errors.nameInvalid");
    }
    if (!phone.trim()) {
      next.phone = t("servicePage.estimate.errors.phoneRequired");
    } else if (!isValidLeadPhone(phone)) {
      next.phone = t("servicePage.estimate.errors.phoneInvalid");
    }
    if (!email.trim()) {
      next.email = t("servicePage.estimate.errors.emailRequired");
    } else if (!isValidLeadEmail(email)) {
      next.email = t("servicePage.estimate.errors.emailInvalid");
    }
    if (!city.trim()) {
      next.city = t("servicePage.estimate.errors.cityRequired");
    }
    setFormErrors(next);
    return Object.keys(next).length === 0;
  };

  const doSubmitQuote = async () => {
    if (isSubmitting || sent) return;
    if (!validateQuote()) return;
    if (!turnstileToken) {
      // Sin token NO se bloquea en silencio (regla de Jose tras la
      // caza del 2026-12-16): aviso visible, reto relanzado y el
      // envío sale solo cuando el token llega.
      sendRequestedRef.current = true;
      setTurnstileNotice(true);
      turnstileRef.current?.reset();
      turnstileBoxRef.current?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
      return;
    }
    const current = quoteMode === "install" ? await refreshPrices() : items;
    const lead = composeSelfBuildLead(
      {
        items: current,
        ...(quoteMode === "install" ? { disks } : {}),
        propertyType,
        city: stripUnsafeChars(city),
        customerMessage: stripUnsafeChars(message),
        ...(quoteMode === "reference"
          ? { missingReference: stripUnsafeChars(missingRef) }
          : {}),
      },
      en ? "en" : "es",
    );
    setIsSubmitting(true);
    const result = await submitServiceLead(
      {
        name,
        email,
        phone,
        subject: lead.subject,
        service: lead.service,
        propertyType,
        message: lead.message,
        smsConsent,
      },
      turnstileToken,
    );
    setIsSubmitting(false);
    if (!result.ok) {
      turnstileRef.current?.reset();
      setTurnstileToken(null);
      if (result.status === 429 || result.code === "RATE_LIMIT") {
        toast.error(t("servicePage.estimate.errors.rateLimit"));
      } else if (result.code === "TURNSTILE") {
        toast.error(t("servicePage.estimate.errors.turnstileFailed"));
      } else {
        toast.error(t("servicePage.estimate.errors.generic"));
      }
      return;
    }
    measureOpenAiLeadCreated();
    try {
      window.sessionStorage.removeItem(SELF_BUILD_DRAFT_KEY);
    } catch {
      // Sin almacenamiento: nada que limpiar.
    }
    toast.success(t("contactPage.toastSent"));
    if (createAccount) {
      // El lead ya quedó guardado y avisado a Jose. El alta de la
      // cuenta va DESPUÉS y con un token fresco de Turnstile (el
      // del lead ya se consumió al verificarlo): se relanza el reto
      // y el alta sale sola cuando el token llega (efecto de abajo).
      // Si el reto no resuelve en 25 s, se pasa a la pantalla de
      // éxito con el aviso honesto de registro manual: el lead, que
      // es lo principal, ya está entregado.
      pendingRegistrationRef.current = true;
      setRegistering(true);
      setIsSubmitting(true);
      setTurnstileToken(null);
      turnstileRef.current?.reset();
      registrationTimerRef.current = setTimeout(() => {
        if (pendingRegistrationRef.current) {
          pendingRegistrationRef.current = false;
          setRegistrationResult("failed");
          setRegistering(false);
          setIsSubmitting(false);
          sentRef.current = true;
          setSent(true);
        }
      }, 25000);
      return;
    }
    sentRef.current = true;
    setSent(true);
  };

  /** Alta de la cuenta de cliente con el token fresco de Turnstile. */
  const postRegistration = async (token: string) => {
    try {
      const response = await fetch("/api/build-system/register-client", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          name,
          email,
          phone,
          locale,
          cf_turnstile_response: token,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        status?: string;
      };
      setRegistrationResult(
        response.ok && data.status === "created"
          ? "created"
          : response.ok && data.status === "exists"
            ? "exists"
            : "failed",
      );
    } catch {
      setRegistrationResult("failed");
    } finally {
      if (registrationTimerRef.current) {
        clearTimeout(registrationTimerRef.current);
        registrationTimerRef.current = null;
      }
      setRegistering(false);
      setIsSubmitting(false);
      sentRef.current = true;
      setSent(true);
    }
  };

  const postRegistrationRef = useRef(postRegistration);
  useEffect(() => {
    postRegistrationRef.current = postRegistration;
  });
  useEffect(() => {
    if (turnstileToken && pendingRegistrationRef.current) {
      pendingRegistrationRef.current = false;
      void postRegistrationRef.current(turnstileToken);
    }
  }, [turnstileToken]);

  const doSubmitQuoteRef = useRef(doSubmitQuote);
  useEffect(() => {
    doSubmitQuoteRef.current = doSubmitQuote;
  });
  useEffect(() => {
    if (turnstileToken && sendRequestedRef.current) {
      sendRequestedRef.current = false;
      void doSubmitQuoteRef.current();
    }
  }, [turnstileToken]);

  const onQuoteSubmit = (event: FormEvent) => {
    event.preventDefault();
    void doSubmitQuote();
  };

  /* ------------------------------ Render: piezas ------------------------------ */

  const optionCardClass = (selected: boolean) =>
    cn(
      "flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition sm:p-5",
      selected
        ? "border-primary bg-primary/[0.06] ring-1 ring-primary/30"
        : "border-border/70 bg-white hover:border-primary/40 hover:bg-primary/[0.03]",
    );

  const stepHeading = (title: string, description: string) => (
    <>
      <h2
        className={cn(
          inter.className,
          "text-xl font-bold text-foreground sm:text-2xl",
        )}
      >
        {title}
      </h2>
      <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
    </>
  );

  /* ----- Secciones del formulario (rediseño 2026-12-18) ----- */

  const sectionHeading = (title: string, description?: string) => (
    <>
      <h3
        className={cn(inter.className, "text-base font-bold text-foreground")}
      >
        {title}
      </h3>
      {description ? (
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
    </>
  );

  /** Textos de cada sección de productos (los de su paso de siempre). */
  const pickStepText = (
    stepId: SelfBuildPickStepId,
  ): { title: string; description: string } => {
    switch (stepId) {
      case "cam-pick":
        return {
          title: t("servicePage.selfBuild.steps.camPickTitle"),
          description: t("servicePage.selfBuild.steps.camPickDescription"),
        };
      case "cam-recorder":
        return {
          title: t("servicePage.selfBuild.steps.recorderTitle"),
          description: t("servicePage.selfBuild.steps.recorderDescription"),
        };
      case "cam-accessories":
        return {
          title: t("servicePage.selfBuild.steps.accessoriesTitle"),
          description: t(
            "servicePage.selfBuild.steps.accessoriesDescription",
          ),
        };
      default: {
        const keys = ALARM_STEP_TEXT_KEYS[stepId] ?? ACCESS_STEP_TEXT_KEYS[stepId];
        return {
          title: t(keys?.title ?? ""),
          description: t(keys?.description ?? ""),
        };
      }
    }
  };

  /** Secciones cuyo paso de siempre NO lleva nota de opcional. */
  const PICK_SECTION_REQUIRED: ReadonlySet<SelfBuildPickStepId> = new Set([
    "cam-pick",
    "cam-recorder",
    "alarm-panel",
    "access-controller",
  ]);

  /**
   * Una sección del formulario: su título, su buscador por
   * referencia AL LADO del título (visible al entrar en la sección,
   * ANTES de la lista) y debajo los productos reales para escoger
   * directamente. Orden fijada por Jose (2026-12-18, reafirmada el
   * 2026-12-19 tras cazar en vivo la sección del hub sin buscador a
   * la vista): el buscador iba DESPUÉS de la lista de 12 productos
   * y quedaba fuera de pantalla, como si la sección no lo tuviera;
   * ahora abre la sección en TODAS las secciones de los tres
   * sistemas, porque todas pasan por aquí. Agregar funciona igual
   * desde el resultado de búsqueda que desde la lista: directo en
   * la tarjeta, con cantidad, y el producto queda en «Tu sistema»
   * sin cambiar de pantalla.
   */
  const pickSection = (stepId: SelfBuildPickStepId) => {
    const text = pickStepText(stepId);
    return (
      <section key={stepId} aria-label={text.title}>
        {sectionHeading(text.title, text.description)}
        {PICK_SECTION_REQUIRED.has(stepId) ? null : (
          <p className="mt-1.5 text-sm text-muted-foreground">
            {t("servicePage.selfBuild.steps.optionalStep")}
          </p>
        )}
        <div className="mt-4">
          <h4 className="text-sm font-bold text-foreground">
            {t("servicePage.selfBuild.sectionBrowse.searchTitle")}
          </h4>
          <div className="mt-2">{searchPanelFor(stepId)}</div>
        </div>
        <div className="mt-5 border-t border-border/60 pt-4">
          <StepBrowse
            stepId={stepId}
            itemByKey={itemByKey}
            onAdd={addProduct}
            onSetQty={setItemQty}
          />
        </div>
      </section>
    );
  };

  /** Títulos de las pantallas de equipos agrupadas. */
  const SCREEN_TEXT: Partial<
    Record<SelfBuildScreenId, { title: string; description: string }>
  > = {
    "cam-cameras": {
      title: t("servicePage.selfBuild.screens.camCamerasTitle"),
      description: t("servicePage.selfBuild.screens.camCamerasDescription"),
    },
    "cam-equipment": {
      title: t("servicePage.selfBuild.screens.camEquipmentTitle"),
      description: t("servicePage.selfBuild.screens.camEquipmentDescription"),
    },
    "alarm-core": {
      title: t("servicePage.selfBuild.screens.alarmCoreTitle"),
      description: t("servicePage.selfBuild.screens.alarmCoreDescription"),
    },
    "alarm-sensors": {
      title: t("servicePage.selfBuild.screens.alarmSensorsTitle"),
      description: t("servicePage.selfBuild.screens.alarmSensorsDescription"),
    },
    "alarm-alerts": {
      title: t("servicePage.selfBuild.screens.alarmAlertsTitle"),
      description: t("servicePage.selfBuild.screens.alarmAlertsDescription"),
    },
    "access-door": {
      title: t("servicePage.selfBuild.screens.accessDoorTitle"),
      description: t("servicePage.selfBuild.screens.accessDoorDescription"),
    },
    "access-extra": {
      title: t("servicePage.selfBuild.screens.accessExtraTitle"),
      description: t("servicePage.selfBuild.screens.accessExtraDescription"),
    },
  };

  /** Una pantalla de equipos: su título y sus secciones en orden. */
  const equipmentScreen = (screen: SelfBuildScreenId) => {
    const text = SCREEN_TEXT[screen];
    const sections = SELF_BUILD_SCREEN_SECTIONS[screen] ?? [];
    return (
      <div>
        {text ? stepHeading(text.title, text.description) : null}
        <div className="mt-7 space-y-10">
          {sections.map((sectionId) => pickSection(sectionId))}
        </div>
      </div>
    );
  };

  const searchPanelFor = (stepId: SelfBuildPickStepId) => (
    <ReferenceSearchPanel
      stepId={stepId}
      query={queries[stepId] ?? ""}
      search={searches[stepId] ?? EMPTY_SEARCH}
      onQueryChange={(value) =>
        setQueries((prev) => ({ ...prev, [stepId]: value }))
      }
      onSearchChange={(state) =>
        setSearches((prev) => ({ ...prev, [stepId]: state }))
      }
      itemByKey={itemByKey}
      onAdd={addProduct}
      onSetQty={setItemQty}
      onQuoteMissing={(reference) => void openQuote("reference", reference)}
    />
  );

  const fieldError = (field: keyof typeof formErrors) =>
    formErrors[field] ? (
      <p role="alert" className="text-xs font-medium text-destructive">
        {formErrors[field]}
      </p>
    ) : null;

  const shareText = composeSelfBuildShareText(items, en ? "en" : "es", disks);
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  /* ------------------------------ Render: estados ------------------------------ */

  if (sent) {
    return (
      <div className="rounded-2xl border border-border/60 bg-card p-6 text-center shadow-soft sm:p-10">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/25">
          <CheckCircle2 className="h-7 w-7" strokeWidth={2} aria-hidden />
        </span>
        <h2
          className={cn(
            inter.className,
            "mt-4 text-xl font-bold text-foreground sm:text-2xl",
          )}
        >
          {t("servicePage.selfBuild.quote.successTitle")}
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
          {quoteMode === "reference"
            ? t("servicePage.selfBuild.quote.referenceSuccessDescription")
            : t("servicePage.selfBuild.quote.successDescription")}
        </p>
        {registrationResult ? (
          <p
            className={cn(
              "mx-auto mt-3 max-w-xl rounded-xl px-4 py-3 text-sm leading-relaxed",
              registrationResult === "failed"
                ? "bg-muted text-muted-foreground"
                : "border border-secondary/50 bg-accent text-accent-foreground",
            )}
          >
            {registrationResult === "created"
              ? t("servicePage.selfBuild.quote.accountCreated")
              : registrationResult === "exists"
                ? t("servicePage.selfBuild.quote.accountExists")
                : t("servicePage.selfBuild.quote.accountFailed")}
          </p>
        ) : null}
        <Button
          type="button"
          onClick={startOver}
          className="mt-6 h-11 rounded-xl px-5 text-sm font-semibold"
        >
          <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
          {t("servicePage.selfBuild.quote.buildAnother")}
        </Button>
      </div>
    );
  }

  if (!gatePassed) {
    return (
      <div className="rounded-2xl border border-border/60 bg-card p-6 shadow-soft sm:p-8">
        <style>{PRINT_CSS}</style>
        <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/20">
          <Search className="h-6 w-6" strokeWidth={2} aria-hidden />
        </span>
        <h2
          className={cn(
            inter.className,
            "mt-4 text-xl font-bold text-foreground sm:text-2xl",
          )}
        >
          {t("servicePage.selfBuild.gate.title")}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
          {t("servicePage.selfBuild.gate.description")}
        </p>
        {/* La condición de la vía, en la franja dorada de la marca. */}
        <p className="mt-4 flex items-start gap-2 rounded-xl border border-secondary/50 bg-accent px-4 py-3 text-sm font-bold leading-snug text-accent-foreground">
          <TriangleAlert
            className="mt-0.5 h-4 w-4 shrink-0"
            strokeWidth={2.5}
            aria-hidden
          />
          {t("servicePage.selfBuild.gate.condition")}
        </p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button
            type="button"
            onClick={() => setGatePassed(true)}
            className="h-11 rounded-xl px-5 text-sm font-semibold"
          >
            {t("servicePage.selfBuild.gate.confirm")}
            <ArrowRight className="ml-2 h-4 w-4" strokeWidth={2.5} aria-hidden />
          </Button>
          <Link
            href="/services/arma-tu-sistema#asistente-guiado"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-primary bg-white px-5 text-sm font-bold text-primary transition hover:bg-primary/[0.06]"
          >
            <Compass className="h-4 w-4" aria-hidden />
            {t("servicePage.selfBuild.gate.toWizardCta")}
          </Link>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          {t("servicePage.selfBuild.gate.toWizard")}
        </p>
      </div>
    );
  }

  /* ------------------------------ Render: el flujo ------------------------------ */

  // Barra de navegación del paso: LA MISMA del asistente guiado
  // (mismo tamaño único de botón h-11/px-5, mismo orden Atrás /
  // Empezar de nuevo / Continuar, misma barra pegajosa) para que
  // las dos vías se sientan hermanas del mismo sistema.
  const navButtonClass = "h-11 rounded-xl px-5 text-sm font-semibold";
  const stepNav = (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={goBack}
        disabled={currentStepIndex === 0 || isSubmitting}
        className={cn(navButtonClass, "order-1")}
      >
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden />
        {t("servicePage.build.back")}
      </Button>
      <Button
        type="button"
        variant="ghost"
        onClick={onStartOverTap}
        disabled={isSubmitting}
        aria-live="polite"
        className={cn(
          navButtonClass,
          "order-3 w-full justify-center sm:order-2 sm:w-auto",
          confirmingStartOver
            ? "bg-destructive/10 text-destructive hover:bg-destructive/15 hover:text-destructive"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
        {confirmingStartOver
          ? t("servicePage.build.startOverConfirm")
          : t("servicePage.build.startOver")}
      </Button>
      {currentStep !== "summary" ? (
        <Button
          type="button"
          onClick={goNext}
          disabled={!canContinue()}
          className={cn(navButtonClass, "order-2 sm:order-3")}
        >
          {t("servicePage.build.continue")}
          <ArrowRight className="ml-2 h-4 w-4" strokeWidth={2.5} aria-hidden />
        </Button>
      ) : null}
    </>
  );

  const hasBuild = items.length > 0 || disks.length > 0;

  return (
    <div>
      <style>{PRINT_CSS}</style>
      <div
        ref={topRef}
        className="rounded-2xl border border-border/60 bg-card p-5 shadow-soft sm:p-8"
      >
        {/* Progreso (el mismo del asistente guiado) */}
        <div className="flex items-center justify-between gap-4">
          <p
            className={cn(
              inter.className,
              "text-xs font-semibold uppercase tracking-[0.1em] text-primary",
            )}
          >
            {currentStep === "place" || currentStep === "systems"
              ? // El total de pasos depende de los sistemas que el
                // cliente elija en el paso 2: prometer «de 3» y saltar
                // a «de 8» al marcar cámaras confundía el progreso
                // (ronda UX 30, 2026-12-17, cazado en sesión). Hasta
                // que el cliente elige, solo se nombra el paso.
                t("servicePage.build.stepOnly").replace(
                  "{n}",
                  String(currentStepIndex + 1),
                )
              : t("servicePage.build.stepOf")
                  .replace("{n}", String(currentStepIndex + 1))
                  .replace("{total}", String(totalSteps))}
          </p>
          {currentStep === "place" || currentStep === "systems" ? null : (
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted sm:max-w-[240px]">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{
                  width: `${((currentStepIndex + 1) / totalSteps) * 100}%`,
                }}
              />
            </div>
          )}
        </div>

        {/* Barra de navegación pegajosa (la misma del asistente) */}
        <div className="sticky top-[var(--site-header-height)] z-30 -mx-5 mt-4 border-b border-border/60 bg-card px-5 py-3 sm:-mx-8 sm:top-[calc(var(--site-header-height)+var(--site-back-band-height))] sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {stepNav}
          </div>
        </div>

        {/* Tira de «Tu sistema»: total en vivo y salto al resumen */}
        {hasBuild && currentStep !== "summary" ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/40 px-4 py-3">
            <p className="text-sm text-muted-foreground">
              <span className="font-bold text-foreground">
                {t("servicePage.selfBuild.build.title")}
              </span>
              {" · "}
              {t(
                items.length + disks.length === 1
                  ? "servicePage.selfBuild.steps.stripItem"
                  : "servicePage.selfBuild.steps.stripItems",
              ).replace(
                "{count}",
                String(items.length + disks.length),
              )}
              {" · "}
              <span
                className={cn(
                  inter.className,
                  "text-base font-bold tabular-nums text-primary",
                )}
              >
                {formatMoney(total)}
              </span>
            </p>
            <button
              type="button"
              onClick={jumpToSummary}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-bold text-primary-foreground transition hover:bg-primary/90"
            >
              {t("servicePage.selfBuild.steps.viewSummary")}
              <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden />
            </button>
          </div>
        ) : null}

        <div className="mt-6">
          {currentStep === "place" ? (
            <div>
              {stepHeading(
                t("servicePage.build.step1.title"),
                t("servicePage.build.step1.description"),
              )}
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {(
                  [
                    {
                      value: "residencial" as const,
                      icon: Home,
                      title: t("servicePage.build.step1.home"),
                      desc: t("servicePage.build.step1.homeDesc"),
                    },
                    {
                      value: "comercial" as const,
                      icon: Building2,
                      title: t("servicePage.build.step1.business"),
                      desc: t("servicePage.build.step1.businessDesc"),
                    },
                  ]
                ).map((option) => {
                  const Icon = option.icon;
                  const selected =
                    placeChosen && propertyType === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        // Un toque por decisión, como en el asistente:
                        // elegir casa o negocio avanza solo al paso 2.
                        setPropertyType(option.value);
                        setPlaceChosen(true);
                        advanceTo(1);
                      }}
                      aria-pressed={selected}
                      className={optionCardClass(selected)}
                    >
                      <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                        <Icon className="h-5 w-5" strokeWidth={2} aria-hidden />
                      </span>
                      <span>
                        <span className="block text-[15px] font-bold text-foreground">
                          {option.title}
                        </span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">
                          {option.desc}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : currentStep === "systems" ? (
            <div>
              {stepHeading(
                t("servicePage.build.step2.title"),
                t("servicePage.build.step2.description"),
              )}
              <div className="mt-5 grid gap-3">
                {(
                  [
                    {
                      value: "camaras" as SelfBuildSystem,
                      icon: Video,
                      title: t("servicePage.build.step2.cameras"),
                      desc: t("servicePage.build.step2.camerasDesc"),
                    },
                    {
                      value: "alarmas" as SelfBuildSystem,
                      icon: BellRing,
                      title: t("servicePage.build.step2.alarms"),
                      desc: t("servicePage.build.step2.alarmsDesc"),
                    },
                    {
                      value: "acceso" as SelfBuildSystem,
                      icon: KeyRound,
                      title: t("servicePage.build.step2.access"),
                      desc: t("servicePage.build.step2.accessDesc"),
                    },
                  ]
                ).map((option) => {
                  const Icon = option.icon;
                  const selected = systems.includes(option.value);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => toggleSystem(option.value)}
                      aria-pressed={selected}
                      className={optionCardClass(selected)}
                    >
                      <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                        <Icon className="h-5 w-5" strokeWidth={2} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-bold text-foreground">
                          {option.title}
                        </span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">
                          {option.desc}
                        </span>
                      </span>
                      <span
                        aria-hidden
                        className={cn(
                          "mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-white text-transparent",
                        )}
                      >
                        <Check className="h-4 w-4" strokeWidth={2.5} />
                      </span>
                    </button>
                  );
                })}
              </div>
              {systemsError ? (
                <p className="mt-3 text-sm text-destructive" role="alert">
                  {t("servicePage.build.step2.selectAtLeastOne")}
                </p>
              ) : null}
            </div>
          ) : currentStep === "cam-cameras" ? (
            <div>
              {stepHeading(
                t("servicePage.selfBuild.screens.camCamerasTitle"),
                t("servicePage.selfBuild.screens.camCamerasDescription"),
              )}
              <div className="mt-7">
                {sectionHeading(
                  t("servicePage.selfBuild.steps.camCountTitle"),
                  t("servicePage.selfBuild.steps.camCountDescription"),
                )}
                <div className="mt-4 flex justify-center">
                  <div className="w-full max-w-[340px]">
                    <CountStepper
                      value={cameraCount === null ? "" : String(cameraCount)}
                      onChange={(v) => {
                        if (v === "") {
                          setCameraCount(null);
                          return;
                        }
                        const parsed = Number.parseInt(v, 10);
                        if (Number.isNaN(parsed)) return;
                        setCameraCount(
                          Math.min(SELF_BUILD_MAX_QTY, Math.max(0, parsed)),
                        );
                        setCameraCountSkipped(false);
                      }}
                      includeNotSure={false}
                      notSureLabel=""
                      lessLabel={t("servicePage.estimate.details.lessLabel")}
                      moreLabel={t("servicePage.estimate.details.moreLabel")}
                    />
                  </div>
                </div>
                <div className="mt-3 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      // Cantidad y elección viven en la MISMA pantalla
                      // (rediseño 2026-12-18): «lo defino al elegirlas»
                      // ya no avanza a otro paso, solo lo registra y
                      // las cámaras quedan justo debajo para escoger.
                      setCameraCount(null);
                      setCameraCountSkipped(true);
                    }}
                    className="inline-flex h-11 items-center px-4 text-sm font-semibold text-primary underline-offset-2 transition hover:underline"
                  >
                    {t("servicePage.selfBuild.steps.camCountSkip")}
                  </button>
                </div>
              </div>
              {cameraProgress.declared !== null ||
              cameraProgress.chosen > 0 ? (
                <div className="mt-4 rounded-xl border border-primary/20 bg-primary/[0.05] px-4 py-3">
                  <p className="text-sm font-semibold text-foreground">
                    {cameraProgress.declared !== null
                      ? t("servicePage.selfBuild.steps.progressOf")
                          .replace(
                            "{chosen}",
                            String(cameraProgress.chosen),
                          )
                          .replace(
                            "{declared}",
                            String(cameraProgress.declared),
                          )
                      : t("servicePage.selfBuild.steps.progressChosenOnly").replace(
                          "{chosen}",
                          String(cameraProgress.chosen),
                        )}
                  </p>
                  {cameraProgress.declared !== null ? (
                    <>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-300"
                          style={{
                            width: `${Math.min(100, (cameraProgress.chosen / cameraProgress.declared) * 100)}%`,
                          }}
                        />
                      </div>
                      {cameraProgress.chosen > cameraProgress.declared ? (
                        <p className="mt-2 text-[13px] leading-snug text-muted-foreground">
                          {t("servicePage.selfBuild.steps.progressOver")}
                        </p>
                      ) : cameraProgress.chosen ===
                        cameraProgress.declared ? (
                        <p className="mt-2 text-[13px] leading-snug text-muted-foreground">
                          {t("servicePage.selfBuild.steps.progressDone")}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                </div>
              ) : null}
              <div className="mt-7">{pickSection("cam-pick")}</div>
            </div>
          ) : currentStep === "cam-equipment" ? (
            <div>
              {stepHeading(
                t("servicePage.selfBuild.screens.camEquipmentTitle"),
                t("servicePage.selfBuild.screens.camEquipmentDescription"),
              )}
              <div className="mt-7 space-y-10">
                <div>
                  {pickSection("cam-recorder")}
                  {capacityWarning ? (
                    <p className="mt-4 flex items-start gap-2 rounded-xl border border-secondary/50 bg-accent px-3.5 py-2.5 text-[13px] font-medium leading-snug text-accent-foreground">
                      <Info
                        className="mt-0.5 h-4 w-4 shrink-0"
                        strokeWidth={2.5}
                        aria-hidden
                      />
                      {t("servicePage.selfBuild.build.compatWarning")
                        .replace("{cameras}", String(capacityWarning.cameras))
                        .replace(
                          "{capacity}",
                          String(capacityWarning.capacity),
                        )}
                    </p>
                  ) : null}
                </div>
                <section
                  aria-label={t("servicePage.selfBuild.steps.storageTitle")}
                >
                  {sectionHeading(
                    t("servicePage.selfBuild.steps.storageTitle"),
                    t("servicePage.selfBuild.steps.storageDescription"),
                  )}
                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {SELF_BUILD_DISK_OPTIONS.map((option) => {
                  const line = disks.find((d) => d.tb === option.tb);
                  return (
                    <div
                      key={option.tb}
                      className="rounded-xl border border-border/60 bg-white p-3"
                    >
                      <p
                        className={cn(
                          inter.className,
                          "text-base font-bold text-foreground",
                        )}
                      >
                        {option.tb} TB
                      </p>
                      <p className="text-sm font-semibold text-primary">
                        {formatMoney(option.price)}
                      </p>
                      {line ? (
                        <div className="mt-2 [&>div]:max-w-full">
                          <CountStepper
                            value={String(line.qty)}
                            onChange={(v) => setDiskQty(option.tb, v)}
                            includeNotSure={false}
                            notSureLabel=""
                            lessLabel={t(
                              "servicePage.estimate.details.lessLabel",
                            )}
                            moreLabel={t(
                              "servicePage.estimate.details.moreLabel",
                            )}
                          />
                        </div>
                      ) : (
                        <Button
                          type="button"
                          onClick={() => addDisk(option.tb)}
                          className="mt-2 h-9 w-full rounded-lg text-[13px] font-semibold"
                        >
                          <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                          {t("servicePage.selfBuild.search.add")}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {(
                  [
                    {
                      value: "none" as const,
                      label: t("servicePage.selfBuild.steps.storageNone"),
                    },
                    {
                      value: "have" as const,
                      label: t("servicePage.selfBuild.steps.storageHave"),
                    },
                  ]
                ).map((option) => {
                  const selected =
                    storageChoice === option.value && disks.length === 0;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        setDisks([]);
                        setStorageChoice(option.value);
                      }}
                      aria-pressed={selected}
                      className={cn(
                        "min-h-[44px] rounded-full border px-4 py-2.5 text-sm font-semibold transition",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/80 bg-white text-foreground hover:border-primary/40",
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {t("servicePage.selfBuild.steps.storageOptional")}
                  </p>
                </section>
                {pickSection("cam-accessories")}
              </div>
            </div>
          ) : currentStep === "alarm-core" ||
            currentStep === "alarm-sensors" ||
            currentStep === "alarm-alerts" ||
            currentStep === "access-door" ||
            currentStep === "access-extra" ? (
            equipmentScreen(currentStep)
          ) : (
            <div id="tu-sistema">
              {stepHeading(
                t("servicePage.selfBuild.steps.summaryTitle"),
                t("servicePage.selfBuild.steps.summaryDescription"),
              )}
              {!hasBuild ? (
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                  {t("servicePage.selfBuild.build.empty")}
                </p>
              ) : (
                <>
                  <ul className="mt-5 space-y-3">
                    {items.map((item) => {
                      const key = itemKey(item);
                      return (
                        <li
                          key={key}
                          className="rounded-xl border border-border/60 bg-white p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                                {item.name}
                              </p>
                              <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                                {item.sku}
                              </p>
                              {item.similarTo ? (
                                <p className="mt-1 text-xs font-semibold text-accent-foreground">
                                  {t(
                                    "servicePage.selfBuild.print.similarMark",
                                  ).replace("{ref}", item.similarTo)}
                                </p>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              onClick={() => removeItem(key)}
                              aria-label={`${t("servicePage.selfBuild.build.remove")}: ${item.sku}`}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
                            </button>
                          </div>
                          <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
                            <div className="w-[168px] max-w-full [&>div]:max-w-full">
                              <CountStepper
                                value={String(item.qty)}
                                onChange={(v) => setItemQty(key, v)}
                                includeNotSure={false}
                                notSureLabel=""
                                lessLabel={t(
                                  "servicePage.estimate.details.lessLabel",
                                )}
                                moreLabel={t(
                                  "servicePage.estimate.details.moreLabel",
                                )}
                              />
                            </div>
                            <div className="text-right">
                              <p className="text-xs text-muted-foreground">
                                {formatMoney(item.unitPrice)}{" "}
                                {en ? "each" : "c/u"}
                              </p>
                              <p
                                className={cn(
                                  inter.className,
                                  "text-base font-bold tabular-nums text-foreground",
                                )}
                              >
                                {formatMoney(item.unitPrice * item.qty)}
                              </p>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {disks.length > 0 ? (
                    <>
                      <ul className="mt-3 space-y-3">
                        {disks.map((disk) => {
                          const price = diskOptionPrice(disk.tb) ?? 0;
                          return (
                            <li
                              key={`disk-${disk.tb}`}
                              className="rounded-xl border border-border/60 bg-white p-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                                  {diskLineName(disk.tb, en ? "en" : "es")}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => removeDisk(disk.tb)}
                                  aria-label={`${t("servicePage.selfBuild.build.remove")}: ${disk.tb} TB`}
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden />
                                </button>
                              </div>
                              <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
                                <div className="w-[168px] max-w-full [&>div]:max-w-full">
                                  <CountStepper
                                    value={String(disk.qty)}
                                    onChange={(v) => setDiskQty(disk.tb, v)}
                                    includeNotSure={false}
                                    notSureLabel=""
                                    lessLabel={t(
                                      "servicePage.estimate.details.lessLabel",
                                    )}
                                    moreLabel={t(
                                      "servicePage.estimate.details.moreLabel",
                                    )}
                                  />
                                </div>
                                <div className="text-right">
                                  <p className="text-xs text-muted-foreground">
                                    {formatMoney(price)} {en ? "each" : "c/u"}
                                  </p>
                                  <p
                                    className={cn(
                                      inter.className,
                                      "text-base font-bold tabular-nums text-foreground",
                                    )}
                                  >
                                    {formatMoney(price * disk.qty)}
                                  </p>
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                      <p className="mt-3 flex items-start gap-2 rounded-xl border border-secondary/50 bg-accent px-3.5 py-2.5 text-[13px] font-medium leading-snug text-accent-foreground">
                        <Info
                          className="mt-0.5 h-4 w-4 shrink-0"
                          strokeWidth={2.5}
                          aria-hidden
                        />
                        {t("servicePage.selfBuild.build.disksNote")}
                      </p>
                    </>
                  ) : null}

                  {capacityWarning ? (
                    <p className="mt-3 flex items-start gap-2 rounded-xl border border-secondary/50 bg-accent px-3.5 py-2.5 text-[13px] font-medium leading-snug text-accent-foreground">
                      <Info
                        className="mt-0.5 h-4 w-4 shrink-0"
                        strokeWidth={2.5}
                        aria-hidden
                      />
                      {t("servicePage.selfBuild.build.compatWarning")
                        .replace("{cameras}", String(capacityWarning.cameras))
                        .replace(
                          "{capacity}",
                          String(capacityWarning.capacity),
                        )}
                    </p>
                  ) : null}

                  <div className="mt-4 border-t border-border/60 pt-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {t("servicePage.selfBuild.build.totalLabel")}
                      </span>
                      <span
                        className={cn(
                          inter.className,
                          "text-2xl font-bold tabular-nums text-primary",
                        )}
                      >
                        {formatMoney(total)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {t("servicePage.selfBuild.build.installPending")}
                    </p>
                  </div>

                  <div className="mt-4 space-y-2">
                    <Button
                      type="button"
                      onClick={() => void onBuy()}
                      disabled={buying || items.length === 0}
                      aria-busy={buying}
                      className="h-11 w-full rounded-xl text-sm font-semibold"
                    >
                      {buying ? (
                        <>
                          <Loader2
                            className="mr-2 h-4 w-4 animate-spin"
                            aria-hidden
                          />
                          {t("servicePage.selfBuild.build.buying")}
                        </>
                      ) : (
                        <>
                          <ShoppingCart
                            className="mr-2 h-4 w-4"
                            aria-hidden
                          />
                          {t("servicePage.selfBuild.build.buy")}
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void openQuote("install")}
                      className="h-11 w-full rounded-xl border-2 border-primary text-sm font-bold text-primary hover:bg-primary/[0.06] hover:text-primary"
                    >
                      <SendHorizontal className="mr-2 h-4 w-4" aria-hidden />
                      {t("servicePage.selfBuild.build.quote")}
                    </Button>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 text-[13px] font-semibold text-foreground transition hover:border-primary/40 hover:text-primary"
                      >
                        <Printer className="h-4 w-4" aria-hidden />
                        {t("servicePage.selfBuild.print.button")}
                      </button>
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 text-[13px] font-semibold text-foreground transition hover:border-primary/40 hover:text-primary"
                      >
                        <Share2 className="h-4 w-4" aria-hidden />
                        {t("servicePage.selfBuild.print.shareWhatsApp")}
                      </a>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {quoteOpen ? (
        <div
          ref={quoteRef}
          className="mt-6 rounded-2xl border border-border/60 bg-card p-4 shadow-soft sm:p-6"
        >
          <h3
            className={cn(inter.className, "text-lg font-bold text-foreground")}
          >
            {quoteMode === "reference"
              ? t("servicePage.selfBuild.quote.referenceTitle")
              : t("servicePage.selfBuild.quote.title")}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {quoteMode === "reference"
              ? t("servicePage.selfBuild.quote.referenceDescription")
              : t("servicePage.selfBuild.quote.description")}
          </p>
          {quoteMode === "reference" ? (
            <p className="mt-3 rounded-xl border border-secondary/50 bg-accent px-4 py-3 text-sm font-semibold text-accent-foreground">
              {en ? "Reference: " : "Referencia: "}
              <span className="font-mono">{missingRef}</span>
            </p>
          ) : null}
          <form onSubmit={onQuoteSubmit} className="mt-4 space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="self-build-name">
                  {t("servicePage.estimate.nameLabel")}
                </Label>
                <input
                  id="self-build-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("servicePage.estimate.namePlaceholder")}
                  autoComplete="name"
                  className={cn(INPUT_CLASS, formErrors.name && ERROR_CLASS)}
                />
                {fieldError("name")}
              </div>
              <div className="space-y-2">
                <Label htmlFor="self-build-phone">
                  {t("servicePage.estimate.phoneLabel")}
                </Label>
                <input
                  id="self-build-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t("servicePage.estimate.phonePlaceholder")}
                  autoComplete="tel"
                  className={cn(INPUT_CLASS, formErrors.phone && ERROR_CLASS)}
                />
                {fieldError("phone")}
              </div>
              <div className="space-y-2">
                <Label htmlFor="self-build-email">
                  {t("servicePage.estimate.emailLabel")}
                </Label>
                <input
                  id="self-build-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("servicePage.estimate.emailPlaceholder")}
                  autoComplete="email"
                  className={cn(INPUT_CLASS, formErrors.email && ERROR_CLASS)}
                />
                {fieldError("email")}
              </div>
              <div className="space-y-2">
                <Label htmlFor="self-build-city">
                  {t("servicePage.estimate.cityLabel")}
                </Label>
                <input
                  id="self-build-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder={t("servicePage.estimate.cityPlaceholder")}
                  autoComplete="address-level2"
                  className={cn(INPUT_CLASS, formErrors.city && ERROR_CLASS)}
                />
                {fieldError("city")}
              </div>
            </div>

            <div className="space-y-2">
              <Label>{t("servicePage.estimate.propertyLabel")}</Label>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    {
                      value: "residencial" as ContactPropertyTypeValue,
                      label: t("servicePage.estimate.propertyHome"),
                    },
                    {
                      value: "comercial" as ContactPropertyTypeValue,
                      label: t("servicePage.estimate.propertyBusiness"),
                    },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setPropertyType(option.value)}
                    aria-pressed={propertyType === option.value}
                    className={cn(
                      "min-h-[44px] rounded-full border px-4 py-2.5 text-sm font-semibold transition",
                      propertyType === option.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border/80 bg-white text-foreground hover:border-primary/40",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="self-build-message">
                {t("servicePage.estimate.messageLabel")}
              </Label>
              <textarea
                id="self-build-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={isSubmitting}
                maxLength={1200}
                className={TEXTAREA_CLASS}
                placeholder={t("servicePage.estimate.messagePlaceholder")}
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
              <input
                type="checkbox"
                checked={smsConsent}
                onChange={(e) => setSmsConsent(e.target.checked)}
                disabled={isSubmitting}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-primary"
              />
              <span>{t("contactPage.smsConsentLabel")}</span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
              <input
                type="checkbox"
                checked={createAccount}
                onChange={(e) => setCreateAccount(e.target.checked)}
                disabled={isSubmitting}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-primary"
              />
              <span>{t("servicePage.selfBuild.quote.createAccountLabel")}</span>
            </label>

            {registering ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {t("servicePage.selfBuild.quote.registeringAccount")}
              </p>
            ) : null}

            <div ref={turnstileBoxRef}>
              <TurnstileFit
                key={turnstileEpoch}
                ref={turnstileRef}
                siteKey={TURNSTILE_SITE_KEY}
                onSuccess={(token) => {
                  setTurnstileToken(token);
                  setTurnstileFailed(false);
                  setTurnstileNotice(false);
                }}
                onExpire={() => {
                  setTurnstileToken(null);
                  turnstileRef.current?.reset();
                }}
                onError={() => {
                  setTurnstileToken(null);
                  setTurnstileFailed(true);
                }}
                options={{
                  theme: "light",
                  language: locale === "es" ? "es" : "en",
                  size: "flexible",
                }}
              />
              {!turnstileToken && (turnstileFailed || turnstileNotice) ? (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-secondary/60 bg-accent px-4 py-3 text-sm text-accent-foreground"
                >
                  <p>{t("servicePage.estimate.errors.turnstilePending")}</p>
                  <button
                    type="button"
                    onClick={retryTurnstile}
                    className="mt-2 font-semibold text-primary underline underline-offset-2"
                  >
                    {t("servicePage.estimate.errors.turnstileRetry")}
                  </button>
                </div>
              ) : null}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button
                type="submit"
                className="h-11 rounded-xl px-6 text-sm font-semibold"
                disabled={isSubmitting}
                aria-busy={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    {t("servicePage.estimate.sending")}
                  </>
                ) : (
                  <>
                    <SendHorizontal className="mr-2 h-4 w-4" aria-hidden />
                    {t("servicePage.selfBuild.quote.submit")}
                  </>
                )}
              </Button>
              <button
                type="button"
                onClick={() => setQuoteOpen(false)}
                className="inline-flex h-11 items-center justify-center px-4 text-sm font-semibold text-muted-foreground transition hover:text-foreground"
              >
                {t("servicePage.selfBuild.quote.backToBuild")}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Hoja de cotización imprimible (fuera de pantalla; solo papel/PDF) */}
      {items.length > 0 ? (
        <div
          id="self-build-quote-sheet"
          aria-hidden
          className="pointer-events-none fixed -left-[9999px] top-0 w-[760px] bg-white text-[#2a2c30]"
        >
          <div className="border-b-4 border-primary pb-4">
            <div className="flex items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logos/logo.png"
                alt={SITE_BRAND_NAME}
                className="h-14 w-auto"
              />
              <div>
                <p className="text-xl font-bold" translate="no">
                  {SITE_BRAND_NAME}
                </p>
                <p className="text-sm text-[#6e7073]">
                  {SITE_CONTACT_ADDRESS} · {SITE_CONTACT_PHONE_DISPLAY}
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-baseline justify-between pt-4">
            <h2 className="text-lg font-bold text-primary">
              {t("servicePage.selfBuild.print.sheetTitle")}
            </h2>
            <p className="text-sm text-[#6e7073]">
              {t("servicePage.selfBuild.print.issuedOn")}:{" "}
              {new Intl.DateTimeFormat(en ? "en-US" : "es-US", {
                dateStyle: "long",
              }).format(new Date())}
            </p>
          </div>
          <table className="mt-4 w-full border-collapse text-sm">
            <thead>
              <tr className="bg-[#eef0f4] text-left">
                <th className="border border-[#d8d8d9] px-2.5 py-2 font-bold">
                  {t("servicePage.selfBuild.print.colReference")}
                </th>
                <th className="border border-[#d8d8d9] px-2.5 py-2 font-bold">
                  {t("servicePage.selfBuild.print.colProduct")}
                </th>
                <th className="border border-[#d8d8d9] px-2.5 py-2 text-center font-bold">
                  {t("servicePage.selfBuild.print.colQty")}
                </th>
                <th className="border border-[#d8d8d9] px-2.5 py-2 text-right font-bold">
                  {t("servicePage.selfBuild.print.colUnit")}
                </th>
                <th className="border border-[#d8d8d9] px-2.5 py-2 text-right font-bold">
                  {t("servicePage.selfBuild.print.colSubtotal")}
                </th>
              </tr>
            </thead>
            <tbody>
              {quoteSheetRows(items, disks, en ? "en" : "es").map((row) => (
                <tr key={`${row.sku}-${row.name}-${row.variantSku ?? ""}`}>
                  <td className="border border-[#d8d8d9] px-2.5 py-2 font-mono text-xs">
                    {row.sku || "—"}
                  </td>
                  <td className="border border-[#d8d8d9] px-2.5 py-2">
                    {row.name}
                    {row.variantSku ? (
                      <span className="block text-xs text-[#6e7073]">
                        {t("servicePage.selfBuild.print.defaultConfig")}:{" "}
                        {row.variantSku}
                      </span>
                    ) : null}
                    {row.similarTo ? (
                      <span className="block text-xs font-semibold text-[#8a6d38]">
                        {t("servicePage.selfBuild.print.similarMark").replace(
                          "{ref}",
                          row.similarTo,
                        )}
                      </span>
                    ) : null}
                  </td>
                  <td className="border border-[#d8d8d9] px-2.5 py-2 text-center tabular-nums">
                    {row.qty}
                  </td>
                  <td className="border border-[#d8d8d9] px-2.5 py-2 text-right tabular-nums">
                    {formatMoney(row.unitPrice)}
                  </td>
                  <td className="border border-[#d8d8d9] px-2.5 py-2 text-right tabular-nums font-semibold">
                    {formatMoney(row.subtotal)}
                  </td>
                </tr>
              ))}
              <tr>
                <td
                  colSpan={4}
                  className="border border-[#d8d8d9] bg-[#eef0f4] px-2.5 py-2.5 text-right font-bold text-primary"
                >
                  {t("servicePage.selfBuild.print.totalLabel")}
                </td>
                <td className="border border-[#d8d8d9] bg-[#eef0f4] px-2.5 py-2.5 text-right text-base font-bold tabular-nums text-primary">
                  {formatMoney(total)}
                </td>
              </tr>
            </tbody>
          </table>
          <div className="mt-4 border-t-2 border-secondary pt-3 text-sm">
            <p className="font-bold">
              {t("servicePage.selfBuild.print.footerInstall")}
            </p>
            <p className="mt-1 text-[#6e7073]">
              {t("servicePage.selfBuild.print.footerPrices")}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
