"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Filter,
  FilterX,
} from "lucide-react";
import Select from "react-select";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  appSelectStyles,
  appToolbarSelectStyles,
} from "@/components/ui/react-select-app-styles";
import { SlideOver, SlideOverFooter } from "@/components/ui/slide-over";
import type { StorefrontPriceTier } from "@/lib/storefront-pricing";
import { storefrontLocalizedText } from "@/modules/catalog/storefront-product.shared";
import {
  STOREFRONT_CATALOG_DEFAULT_PAGE_SIZE,
  STOREFRONT_CATALOG_DEFAULT_QUERY,
  STOREFRONT_CATALOG_PAGE_SIZE_OPTIONS,
  parseStorefrontCatalogQuery,
  writeStorefrontCatalogQuery,
  type StorefrontCatalogPageData,
  type StorefrontCatalogQuery,
  type StorefrontCatalogSort,
  type StorefrontCatalogStockFilter,
} from "@/modules/catalog/storefront-catalog.shared";
import type { Locale } from "@/components/i18n/translations";
import { useI18n } from "@/components/i18n/I18nProvider";
import {
  adminServiceLikeInputClassName,
  adminSlideOverNestedScrollClassName,
  adminSlideOverSectionClassName,
} from "@/components/admin/admin-form-classes";
import { cn } from "@/utils/cn";
import { StorefrontProductGrid } from "./StorefrontProductGrid";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  markListingScrollRestored,
  readListingScroll,
  saveListingScroll,
} from "@/lib/listing-scroll";
import { readLastBackArrival, readLastPopArrival } from "@/lib/history-trail";
import { readCatalogPrefs, saveCatalogPrefs } from "@/lib/catalog-prefs";

const PAGE_SIZE_OPTIONS = STOREFRONT_CATALOG_PAGE_SIZE_OPTIONS;
const DEFAULT_PAGE_SIZE = STOREFRONT_CATALOG_DEFAULT_PAGE_SIZE;
/** Espera tras teclear un precio antes de pedir la nueva p\u00e1gina al servidor. */
const PRICE_DEBOUNCE_MS = 400;

/** react-select dentro del SlideOver: menú por encima del área scroll (mismo criterio que `FormSelectField` con portal). */
const catalogSlideOverSelectStyles: typeof appSelectStyles = {
  ...appSelectStyles,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  menu: (base: any, state: any) => {
    const base2 =
      typeof appSelectStyles.menu === "function"
        ? appSelectStyles.menu(base, state)
        : base;
    return { ...base2, zIndex: 9999 };
  },
};

type PageSizeOption = { value: number; label: string };

type StockFilterKey = StorefrontCatalogStockFilter;
type SortKey = StorefrontCatalogSort;
type SortOption = { value: SortKey; label: string };
type FilterSectionKey =
  | "category"
  | "brand"
  | "price"
  | "specific"
  | "stock"
  | "offers";

const DEFAULT_EXPANDED_FILTER_SECTIONS: Record<FilterSectionKey, boolean> = {
  category: true,
  brand: true,
  price: true,
  specific: false,
  stock: false,
  offers: false,
};

function toggleInList<T>(list: T[], value: T): T[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Slug del producto de un enlace de tarjeta (`/products/<slug>`), o `null`
 * si el enlace no es de una ficha (las vistas `/products/featured` y
 * `/products/offers` son listados, no fichas).
 */
function productSlugFromAnchor(anchor: HTMLAnchorElement): string | null {
  let pathname: string;
  try {
    pathname = new URL(anchor.href).pathname;
  } catch {
    return null;
  }
  const match = /^\/products\/([^/]+)$/.exec(pathname);
  if (!match) return null;
  const slug = match[1];
  if (slug === "featured" || slug === "offers") return null;
  return slug;
}

/**
 * Altura de la pila pegajosa que queda sobre el contenido al desplazar.
 * Desde 640px es la suma de las constantes CSS puras (header + banda
 * «Volver» + barra de migas). En móvil (mejora 2026-12-12) la banda y
 * las migas ya no son pegajosas (`.gc-m-unstick`) y el header se
 * compacta al bajar, así que la altura real es la del propio header en
 * ese instante: se mide el elemento (medir para un cálculo de scroll
 * no es reescribir la variable; la regla iOS del 2026-12-06 prohíbe
 * reescribirla, no leer el layout).
 */
function stickyStackHeightPx(): number {
  if (window.matchMedia("(max-width: 639.98px)").matches) {
    const header = document.querySelector("header");
    return header ? header.offsetHeight : 105;
  }
  const rootStyle = getComputedStyle(document.documentElement);
  return [
    "--site-header-height",
    "--site-back-band-height",
    "--site-crumb-bar-height",
  ].reduce(
    (sum, name) =>
      sum + (Number.parseFloat(rootStyle.getPropertyValue(name)) || 0),
    0,
  );
}

/**
 * Respaldo de la restauración de scroll: si la posición guardada ya no
 * se puede alcanzar (la página quedó más corta de lo que era), se lleva
 * la vista a la tarjeta del producto que se abrió, bajo la pila pegajosa
 * completa (header + banda «Volver» + barra de migas), para que el
 * usuario siga deslizando desde ese producto.
 */
function findListingCard(slug: string): Element | null {
  const targetPath = `/products/${slug}`;
  for (const anchor of document.querySelectorAll<HTMLAnchorElement>(
    'a[href^="/products/"]',
  )) {
    let pathname: string;
    try {
      pathname = new URL(anchor.href).pathname;
    } catch {
      continue;
    }
    if (pathname === targetPath) {
      return anchor.closest("li") ?? anchor;
    }
  }
  return null;
}

/** Altura total que la pila pegajosa ocupa sobre el listado (con la barra de filtros). */
function fullStickyStackPx(): number {
  const toolbar = document.querySelector<HTMLElement>(
    "[data-catalog-toolbar]",
  );
  return stickyStackHeightPx() + (toolbar ? toolbar.offsetHeight : 0);
}

/**
 * ¿La tarjeta quedó con su parte superior TAPADA por la pila pegajosa?
 * La restauración por `scrollY` guardado puede asentar la vista unos
 * píxeles por encima de donde el cliente la dejó (la altura de la
 * página cambia mientras cargan las imágenes y el navegador ancla el
 * scroll), y la tarjeta abierta quedaba bajo la barra de filtros, sin
 * foto ni marca (cazado en sesión en las rondas 25-28 al usar
 * «Volver»). La comprobación es contra el borde inferior de la pila:
 * si el inicio de la tarjeta está por encima de ese borde, está
 * recortada aunque el `scrollY` sea «el guardado».
 */
function listingCardClippedBySticky(slug: string): boolean {
  const card = findListingCard(slug);
  if (!card) return false;
  return card.getBoundingClientRect().top < fullStickyStackPx() - 4;
}

function scrollToListingProductAnchor(slug: string): void {
  const card = findListingCard(slug);
  if (!card) return;
  /**
   * La tarjeta debe quedar bajo la pila pegajosa COMPLETA, incluida la
   * barra de herramientas del catálogo (filtros/orden), que también es
   * `sticky` y se pega justo debajo de las migas: sin su altura, el
   * ancla dejaba la tarjeta con la parte superior (foto y marca)
   * tapada por esa barra, que es el «aterriza recortado» cazado en
   * sesión en las rondas 25-28 tanto al volver de una ficha como al
   * cambiar el tamaño de página. Su altura se mide del DOM porque
   * cambia con el ancho (una o dos filas) y no tiene variable CSS.
   */
  const stackHeight = fullStickyStackPx();
  const top =
    card.getBoundingClientRect().top + window.scrollY - stackHeight - 8;
  window.scrollTo({ top: Math.max(0, top), behavior: "auto" });
}

/**
 * Ancla del cambio de tamaño de página (defecto cazado por Jose en
 * vivo, 2026-12-15): al pasar de 20 a 100 por página a mitad de
 * recorrido, el listado volvía a la primera página y re-mostraba desde
 * el principio lo ya visto. La posición del cliente es el ÚLTIMO
 * producto visible de la página actual: el cambio de tamaño navega a
 * la página del nuevo tamaño que contiene ese producto y, al
 * renderizar, la vista se posiciona sobre su tarjeta para continuar
 * desde ahí, sin saltarse ninguno y sin repetir la página desde su
 * inicio. El ancla viaja en sessionStorage porque en el árbol público
 * el cambio de tamaño es una navegación de documento completa (la
 * memoria del componente no sobrevive) y en el dinámico es una
 * navegación SPA: el mismo mecanismo cubre ambas.
 */
const SIZE_ANCHOR_STORAGE_KEY = "gc-catalog-size-anchor";
const SIZE_ANCHOR_MAX_AGE_MS = 60_000;

/**
 * La misma vista del catálogo se sirve con y sin prefijo de idioma
 * (`/es/products…` en el árbol público, `/products…` en el dinámico):
 * el ancla se guarda al cambiar el tamaño en un árbol y se consume
 * tras la navegación de documento en el otro, así que la comparación
 * de destinos se hace sin el prefijo. Sin esta normalización la URL
 * guardada no casaba con la del aterrizaje y el ancla no se aplicaba
 * nunca en ese camino: la vista quedaba arriba del todo o donde el
 * navegador recortaba el scroll (el pie de página), que es el
 * aterrizaje en el footer repetido en las rondas nocturnas del
 * 2026-12-17.
 */
function stripCatalogLocalePrefix(href: string): string {
  return href.replace(/^\/(?:es|en)(?=\/|\?|$)/, "") || "/";
}

type SizeAnchorEntry = {
  slug: string;
  href: string;
  at: number;
  /**
   * Tamaño y página DESTINO según la query del servidor. El consumo
   * los exige contra la `query` que trae la página renderizada: sin
   * esta guarda, el intento podía consumir el ancla contra la lista
   * VIEJA (ver el consumo más abajo), porque el producto ancla está
   * en las dos listas por construcción.
   */
  pageSize: number;
  page: number;
};

function saveSizeAnchor(entry: SizeAnchorEntry): void {
  try {
    window.sessionStorage.setItem(
      SIZE_ANCHOR_STORAGE_KEY,
      JSON.stringify(entry),
    );
  } catch {
    // Almacenamiento no disponible: el cambio de tamaño navega igual.
  }
}

function readSizeAnchor(): SizeAnchorEntry | null {
  try {
    const raw = window.sessionStorage.getItem(SIZE_ANCHOR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SizeAnchorEntry>;
    if (
      typeof parsed.slug !== "string" ||
      typeof parsed.href !== "string" ||
      typeof parsed.at !== "number"
    ) {
      return null;
    }
    /**
     * Las entradas guardadas por la versión anterior no traen el
     * destino (`pageSize`/`page`): se deriva de la propia URL destino
     * (el parámetro `size` ausente es el tamaño por defecto y `page`
     * es 1-based en la URL y 0-based en la query), para que la guarda
     * del consumo les aplique igual en vez de quedar sin ancla.
     */
    let { pageSize, page } = parsed;
    if (typeof pageSize !== "number" || typeof page !== "number") {
      const params = new URLSearchParams(
        parsed.href.includes("?")
          ? parsed.href.slice(parsed.href.indexOf("?") + 1)
          : "",
      );
      const sizeParam = Number(params.get("size"));
      pageSize =
        Number.isFinite(sizeParam) && sizeParam > 0
          ? sizeParam
          : DEFAULT_PAGE_SIZE;
      const pageParam = Number(params.get("page"));
      page =
        Number.isFinite(pageParam) && pageParam > 0 ? pageParam - 1 : 0;
    }
    return { slug: parsed.slug, href: parsed.href, at: parsed.at, pageSize, page };
  } catch {
    return null;
  }
}

function clearSizeAnchor(): void {
  try {
    window.sessionStorage.removeItem(SIZE_ANCHOR_STORAGE_KEY);
  } catch {
    // Sin almacenamiento no hay nada que limpiar.
  }
}

function FilterPanelSection({
  className,
  title,
  description,
  isOpen,
  onToggle,
  children,
}: {
  className?: string;
  title: string;
  description?: string;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className={className}>
      <button
        type="button"
        className="w-full text-left"
        onClick={onToggle}
        aria-expanded={isOpen}
      >
        <span className="block min-w-0">
          <span className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold tracking-wide text-foreground">
              {title}
            </span>
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-xl font-medium leading-none text-muted-foreground"
              aria-hidden
            >
              {isOpen ? "−" : "+"}
            </span>
          </span>
          {description ? (
            <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
              {description}
            </span>
          ) : null}
        </span>
      </button>
      {isOpen ? <div className="mt-4">{children}</div> : null}
    </section>
  );
}

type Props = {
  /** Página ya filtrada, ordenada y paginada en servidor (`loadStorefrontCatalogPage`). */
  catalog: StorefrontCatalogPageData;
  priceTier: StorefrontPriceTier;
  /**
   * Árbol público cacheable `(pub)` (proyecto de caché de borde,
   * 2026-12-12): la query de la URL llega por prop (la fija el servidor
   * al generar la variante: "" o `page=N`) y el catálogo NO lee
   * `useSearchParams()`, cuyo bailout CSR impediría el prerender ISR.
   * Sin esta prop, el catálogo lee la query viva como siempre. Los
   * filtros en el árbol público navegan a URLs con parámetros, que el
   * proxy deja en el árbol dinámico: la interacción completa sigue ahí.
   */
  staticQueryString?: string;
};

export function StorefrontProductCatalog(props: Props) {
  if (props.staticQueryString !== undefined) {
    return (
      <StorefrontProductCatalogInner
        {...props}
        searchParamsString={props.staticQueryString}
      />
    );
  }
  return <StorefrontProductCatalogWithParams {...props} />;
}

function StorefrontProductCatalogWithParams(props: Props) {
  const searchParams = useSearchParams();
  return (
    <StorefrontProductCatalogInner
      {...props}
      searchParamsString={searchParams.toString()}
    />
  );
}

function StorefrontProductCatalogInner({
  catalog,
  priceTier,
  staticQueryString,
  searchParamsString,
}: Props & { searchParamsString: string }) {
  const {
    products,
    facets,
    filteredCount,
    query,
    locale: dataLocale,
  } = catalog;
  const { locale, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = searchParamsString;
  const collatorLocale = locale === "en" ? "en" : "es";

  const sortOptions = useMemo<SortOption[]>(
    () => [
      { value: "relevance", label: t("storefront.catalog.sortRelevance") },
      { value: "name_asc", label: t("storefront.catalog.sortNameAsc") },
      { value: "name_desc", label: t("storefront.catalog.sortNameDesc") },
      { value: "price_asc", label: t("storefront.catalog.sortPriceAsc") },
      { value: "price_desc", label: t("storefront.catalog.sortPriceDesc") },
      { value: "date_desc", label: t("storefront.catalog.sortDateDesc") },
      { value: "date_asc", label: t("storefront.catalog.sortDateAsc") },
    ],
    [t],
  );

  const sortSelectWidthCh =
    sortOptions.reduce((max, option) => Math.max(max, option.label.length), 0) +
    8;

  const [panelOpen, setPanelOpen] = useState(false);
  const [expandedSections, setExpandedSections] = useState<
    Record<FilterSectionKey, boolean>
  >(DEFAULT_EXPANDED_FILTER_SECTIONS);
  const pageSizeSelectId = useId();

  /**
   * La URL es la fuente de verdad; `current` refleja al instante el cambio
   * solicitado mientras el servidor devuelve la nueva página.
   */
  const [isNavigating, startNavigation] = useTransition();
  const [current, setOptimisticQuery] = useOptimistic(query);

  /**
   * Árbol público cacheable `(pub)`: la página servida pertenece a un
   * árbol de segmentos DISTINTO del dinámico (`[locale]/…` frente a
   * `…`), así que una navegación suave del router hacia una URL con
   * parámetros que el proxy deja en el árbol dinámico (todo lo que no
   * sea solo `page`: tamaño, orden, filtros, búsqueda) hace que el
   * servidor responda 500 a la petición de vuelo y el cliente descarta
   * la navegación: el estado optimista revierte y el control vuelve al
   * valor anterior (verificado en producción el 2026-12-13 con el
   * selector de «Productos por página»: elegir 50 dejaba la vista en
   * 20). Esas navegaciones salen del árbol público con una navegación
   * de documento completa: el navegador pide la URL, el proxy la deja
   * en el dinámico y la vista llega ya resuelta en servidor. Los
   * cambios de solo página se quedan en el árbol público y conservan
   * la navegación suave de siempre.
   */
  const isPublicTree = staticQueryString !== undefined;
  const needsDocumentNavigation = useCallback((qs: string): boolean => {
    if (!qs) return false;
    for (const key of new URLSearchParams(qs).keys()) {
      if (key !== "page") return true;
    }
    return false;
  }, []);

  /**
   * Bandera de «lista nueva desde su inicio»: la ponen los cambios de
   * filtros u orden y el vaciado completo (todos vuelven a la página
   * 0) y la consume el efecto de layout junto al de la paginación
   * cuando el servidor confirma la lista nueva. Sin ella, filtrar a
   * mitad de lista dejaba el scroll donde estaba y el navegador lo
   * recortaba contra el final de la lista corta: el aterrizaje en el
   * pie de página de las rondas nocturnas del 2026-12-17.
   */
  const pendingFilterTopRef = useRef(false);

  const navigate = useCallback(
    (next: StorefrontCatalogQuery) => {
      const qs = writeStorefrontCatalogQuery(
        next,
        new URLSearchParams(searchParams),
      ).toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (isPublicTree && needsDocumentNavigation(qs)) {
        setOptimisticQuery(next);
        window.location.assign(url);
        return;
      }
      startNavigation(() => {
        setOptimisticQuery(next);
        router.replace(url, { scroll: false });
      });
    },
    [
      pathname,
      router,
      searchParams,
      setOptimisticQuery,
      isPublicTree,
      needsDocumentNavigation,
    ],
  );

  /**
   * Cambio de PÁGINA: a diferencia de filtros y orden (que sustituyen la
   * entrada actual con `replace`), pasar de página es un paso de historial
   * real (`push`). Con `replace` la página 2 ocupaba el lugar de la 1 y el
   * botón «Volver» saltaba fuera de la categoría, perdiendo la página 1:
   * la secuencia que pide el dueño es página 2 → Volver → página 1 →
   * Volver → paso anterior, y eso exige una entrada por página.
   */
  const navigateToPage = useCallback(
    (next: StorefrontCatalogQuery) => {
      const qs = writeStorefrontCatalogQuery(
        next,
        new URLSearchParams(searchParams),
      ).toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (isPublicTree && needsDocumentNavigation(qs)) {
        setOptimisticQuery(next);
        window.location.assign(url);
        return;
      }
      startNavigation(() => {
        setOptimisticQuery(next);
        router.push(url, { scroll: false });
      });
    },
    [
      pathname,
      router,
      searchParams,
      setOptimisticQuery,
      isPublicTree,
      needsDocumentNavigation,
    ],
  );

  /** Cambiar cualquier filtro u orden vuelve a la primera página (como antes). */
  const updateFilters = (patch: Partial<StorefrontCatalogQuery>) => {
    // El orden elegido se recuerda entre sesiones (lib/catalog-prefs).
    if (patch.sort !== undefined) saveCatalogPrefs({ sort: patch.sort });
    pendingFilterTopRef.current = true;
    navigate({ ...current, ...patch, page: 0 });
  };

  /**
   * Cambio de tamaño de página CONSERVANDO la posición (defecto de
   * Jose, 2026-12-15): el ancla es el último producto visible de la
   * página actual. La página destino es la del nuevo tamaño que
   * contiene ese producto (`floor(índice del ancla / tamaño nuevo)`),
   * así ningún producto se salta; el ancla guardada posiciona la vista
   * sobre esa tarjeta al renderizar la página nueva, así que tampoco
   * se re-muestra la página desde su inicio. Sin productos en la
   * página (listado vacío) se conserva el comportamiento anterior.
   * La aplicación automática de la preferencia recordada al llegar a
   * un listado NO pasa por aquí: quien acaba de llegar no tiene
   * recorrido que conservar.
   */
  const changePageSize = (newSize: number) => {
    if (newSize === query.pageSize || products.length === 0) {
      navigate({ ...current, pageSize: newSize, page: 0 });
      return;
    }
    const anchorProduct = products[products.length - 1];
    const anchorIndex = query.page * query.pageSize + products.length - 1;
    const next: StorefrontCatalogQuery = {
      ...current,
      pageSize: newSize,
      page: Math.floor(anchorIndex / newSize),
    };
    const qs = writeStorefrontCatalogQuery(
      next,
      new URLSearchParams(searchParams),
    ).toString();
    saveSizeAnchor({
      slug: anchorProduct.slug,
      href: qs ? `${pathname}?${qs}` : pathname,
      at: Date.now(),
      pageSize: next.pageSize,
      page: next.page,
    });
    navigate(next);
  };

  /**
   * Preferencias de listado recordadas (tamaño de página y orden,
   * lib/catalog-prefs): al montar un listado cuya URL NO trae ese
   * parámetro se aplica lo que el cliente eligió en visitas
   * anteriores. La URL manda siempre: un enlace compartido con
   * `?size=` o `?sort=` no se toca. Una sola vez por montaje.
   */
  const prefsAppliedRef = useRef(false);
  useEffect(() => {
    if (prefsAppliedRef.current) return;
    prefsAppliedRef.current = true;
    const params = new URLSearchParams(searchParams);
    const prefs = readCatalogPrefs();
    const patch: Partial<StorefrontCatalogQuery> = {};
    if (
      !params.has("size") &&
      prefs.pageSize !== undefined &&
      prefs.pageSize !== query.pageSize
    ) {
      patch.pageSize = prefs.pageSize;
    }
    if (
      !params.has("sort") &&
      prefs.sort !== undefined &&
      prefs.sort !== query.sort
    ) {
      patch.sort = prefs.sort;
    }
    if (Object.keys(patch).length > 0) {
      /**
       * La preferencia recordada se aplica con una navegación de
       * documento con `replace`, NUNCA con `navigate()`: esa vía fija
       * la query optimista al instante, así que la etiqueta del orden
       * pasaba a decir «Precio: menor a mayor» mientras la lista en
       * pantalla seguía siendo la de relevancia durante los ~2 s que
       * la búsqueda tarda en responder, y a los ~2-3 s la lista
       * «saltaba» a ordenarse (defecto de primer pintado cazado en
       * sesión en las rondas 24-28, con «Eagle Eye CMVR 620» y
       * «camara domo hikvison»). Con `replace` el navegador muestra
       * su carga normal y la página nueva llega ya resuelta del
       * servidor: la etiqueta y la lista nunca discrepan, y la URL
       * sin la preferencia no queda en el historial. Al llegar, la
       * URL ya trae los parámetros, así que el efecto no se repite.
       */
      /**
       * La URL destino se construye desde la URL REAL del navegador
       * (su ruta canónica y sus parámetros tal cual están), no desde
       * la `query` del servidor ni desde `usePathname()`: la ruta
       * interna lleva el prefijo de idioma (`/es/products`) y una
       * navegación de documento cruda a esa ruta redirige a la
       * canónica PERDIENDO la query, y la `query` del servidor puede
       * venir sin el texto buscado en el montaje que cruza de árbol.
       * Así se perdió la búsqueda al entrar desde la home en la
       * primera verificación de la ronda 28 (aterrizaje en
       * `/products?sort=price_asc` sin `q`, con «Todos los
       * productos»): la página nueva conserva TODO lo que el cliente
       * pidió y solo suma la preferencia recordada.
       */
      const realParams = new URLSearchParams(window.location.search);
      const next = {
        ...parseStorefrontCatalogQuery(realParams),
        ...patch,
        page: 0,
      };
      const qs = writeStorefrontCatalogQuery(next, realParams).toString();
      const base = window.location.pathname;
      window.location.replace(qs ? `${base}?${qs}` : base);
    }
    // Solo al montar: la preferencia se aplica a la llegada, no en
    // cada cambio de la URL durante la visita.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Texto de precio mientras se escribe; `null` = sin edición pendiente (se usa la URL). */
  const [priceDraft, setPriceDraft] = useState<{ min: string; max: string } | null>(
    null,
  );
  const priceMin = priceDraft?.min ?? current.priceMin;
  const priceMax = priceDraft?.max ?? current.priceMax;

  useEffect(() => {
    if (!priceDraft) return;
    const timer = window.setTimeout(() => {
      setPriceDraft(null);
      if (
        priceDraft.min !== current.priceMin ||
        priceDraft.max !== current.priceMax
      ) {
        navigate({
          ...current,
          priceMin: priceDraft.min,
          priceMax: priceDraft.max,
          page: 0,
        });
      }
    }, PRICE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [priceDraft, current, navigate]);

  const setPriceMin = (value: string) =>
    setPriceDraft({ min: value, max: priceMax });
  const setPriceMax = (value: string) =>
    setPriceDraft({ min: priceMin, max: value });

  /**
   * El cambio de idioma no recarga los Server Components: si la búsqueda o el orden
   * por nombre dependen del idioma, se pide de nuevo la página una sola vez.
   */
  const refreshedLocaleRef = useRef<Locale | null>(null);
  useEffect(() => {
    if (locale === dataLocale) return;
    const dependsOnLocale =
      current.q !== "" ||
      current.sort === "name_asc" ||
      current.sort === "name_desc";
    if (!dependsOnLocale || refreshedLocaleRef.current === locale) return;
    refreshedLocaleRef.current = locale;
    startNavigation(() => router.refresh());
  }, [locale, dataLocale, current.q, current.sort, router]);

  const sectionHasActiveSelection = (key: FilterSectionKey): boolean => {
    if (key === "category") return current.categoryIds.length > 0;
    if (key === "brand") return current.brandIds.length > 0;
    if (key === "price")
      return priceMin.trim() !== "" || priceMax.trim() !== "";
    if (key === "specific") return current.specificIds.length > 0;
    if (key === "stock") return current.stock.length > 0;
    return current.discountOnly;
  };

  const currentActiveSectionMap = (): Record<FilterSectionKey, boolean> => ({
    category: sectionHasActiveSelection("category"),
    brand: sectionHasActiveSelection("brand"),
    price: sectionHasActiveSelection("price"),
    specific: sectionHasActiveSelection("specific"),
    stock: sectionHasActiveSelection("stock"),
    offers: sectionHasActiveSelection("offers"),
  });

  useEffect(() => {
    if (!panelOpen) return;
    const active = currentActiveSectionMap();
    setExpandedSections((prev) => ({
      category: prev.category || active.category,
      brand: prev.brand || active.brand,
      price: prev.price || active.price,
      specific: prev.specific || active.specific,
      stock: prev.stock || active.stock,
      offers: prev.offers || active.offers,
    }));
  }, [
    panelOpen,
    current.categoryIds,
    current.brandIds,
    priceMin,
    priceMax,
    current.specificIds,
    current.stock,
    current.discountOnly,
  ]);

  const brandOptions = useMemo(() => {
    return facets.brands
      .map((b) => ({
        id: b.id,
        name: storefrontLocalizedText(locale, b.name, b.name_en),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, collatorLocale));
  }, [facets.brands, locale, collatorLocale]);

  const categoryOptions = useMemo(() => {
    const fallback = t("storefront.catalog.categoryFallback");
    return facets.categories
      .map((c) => ({
        id: c.id,
        name: storefrontLocalizedText(
          locale,
          c.name?.trim() || fallback,
          c.name_en,
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, collatorLocale));
  }, [facets.categories, locale, collatorLocale, t]);

  const specificOptionsByGeneral = useMemo(() => {
    const generals = new Map<
      string,
      { id: string; name: string; specifics: Map<string, string> }
    >();
    for (const s of facets.specifics) {
      if (!generals.has(s.general_id)) {
        generals.set(s.general_id, {
          id: s.general_id,
          name: storefrontLocalizedText(
            locale,
            s.general_name,
            s.general_name_en,
          ),
          specifics: new Map(),
        });
      }
      const g = generals.get(s.general_id)!;
      if (!g.specifics.has(s.id)) {
        g.specifics.set(
          s.id,
          storefrontLocalizedText(locale, s.name, s.name_en),
        );
      }
    }
    return Array.from(generals.values())
      .map((g) => ({
        generalId: g.id,
        generalName: g.name,
        specifics: Array.from(g.specifics.entries())
          .map(([id, name]) => ({ id, name }))
          .sort((a, b) => a.name.localeCompare(b.name, collatorLocale)),
      }))
      .filter((g) => g.specifics.length > 0)
      .sort((a, b) =>
        a.generalName.localeCompare(b.generalName, collatorLocale),
      );
  }, [facets.specifics, locale, collatorLocale]);

  const priceBounds = useMemo(() => {
    const range =
      priceTier === "business" ? facets.priceBusiness : facets.priceClient;
    if (range.min == null || range.max == null) return { min: 0, max: 0 };
    return { min: range.min, max: range.max };
  }, [facets.priceBusiness, facets.priceClient, priceTier]);

  const sliderMinBound = Math.floor(priceBounds.min);
  const sliderMaxBound = Math.ceil(priceBounds.max);
  const hasPriceRange = sliderMaxBound > sliderMinBound;

  const inputMinValue = priceMin.trim() === "" ? Number.NaN : Number(priceMin);
  const inputMaxValue = priceMax.trim() === "" ? Number.NaN : Number(priceMax);
  const resolvedMin = Number.isFinite(inputMinValue)
    ? clamp(Math.round(inputMinValue), sliderMinBound, sliderMaxBound)
    : sliderMinBound;
  const resolvedMax = Number.isFinite(inputMaxValue)
    ? clamp(Math.round(inputMaxValue), sliderMinBound, sliderMaxBound)
    : sliderMaxBound;
  const sliderMinValue = Math.min(resolvedMin, resolvedMax);
  const sliderMaxValue = Math.max(resolvedMin, resolvedMax);
  const sliderSpan = Math.max(1, sliderMaxBound - sliderMinBound);
  const sliderStartPercent =
    ((sliderMinValue - sliderMinBound) / sliderSpan) * 100;
  const sliderEndPercent =
    ((sliderMaxValue - sliderMinBound) / sliderSpan) * 100;

  /** Productos del listado sin filtros (antes `products.length`). */
  const totalProducts = facets.total;
  const pageSize = current.pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize) || 1);
  const safePageIndex = Math.min(current.page, Math.max(0, totalPages - 1));

  const startRow = filteredCount === 0 ? 0 : safePageIndex * pageSize + 1;
  const endRow = Math.min((safePageIndex + 1) * pageSize, filteredCount);

  const mergedPageSizeOptions = useMemo(
    () =>
      [...new Set([...PAGE_SIZE_OPTIONS, DEFAULT_PAGE_SIZE])].sort(
        (a, b) => a - b,
      ),
    [],
  );

  const pageSizeSelectOptions = useMemo<PageSizeOption[]>(
    () =>
      mergedPageSizeOptions.map((size) => ({
        value: size,
        label: String(size),
      })),
    [mergedPageSizeOptions],
  );

  const pageSizeValue =
    pageSizeSelectOptions.find((o) => o.value === pageSize) ??
    pageSizeSelectOptions[0] ??
    null;

  const canPrev = safePageIndex > 0;
  const canNext = safePageIndex < totalPages - 1;

  /**
   * Scroll al cambiar de página con la paginación: la navegación usa
   * `scroll: false`, así que sin esto el usuario se quedaba abajo (donde
   * están los controles) al pasar de página y tenía que subir a mano. La
   * bandera la pone SOLO `goToPage` (botones de primera/anterior/
   * siguiente/última): el efecto corre cuando el servidor confirma la
   * página nueva y sube al inicio del listado. Volver con el historial
   * (paso atrás a la página anterior) nunca pone la bandera, así que la
   * restauración de posición del navegador queda intacta.
   */
  const catalogRootRef = useRef<HTMLDivElement>(null);
  const pendingPageTopRef = useRef(false);

  const goToPage = (pageIndex: number) => {
    pendingPageTopRef.current = true;
    navigateToPage({ ...current, page: pageIndex });
  };

  /**
   * SEO4-2 (2026-12-12, aprobado por Jose): los controles de paginación eran
   * <button> con router.push y el HTML servido no contenía ningún href
   * `?page=`, así que un rastreador sin JS no podía descubrir las páginas
   * profundas de los listados. Ahora los controles habilitados son <Link>
   * con el href real construido con el mismo serializador que usa la
   * navegación. El comportamiento no cambia: `Link` navega con push (una
   * entrada de historial por página, como `navigateToPage`), `scroll={false}`
   * conserva la posición y el onClick solo prepara la bandera de subida al
   * listado y el estado optimista, sin interceptar la navegación. Cuando el
   * control está deshabilitado (primera/última página) se sigue sirviendo el
   * <Button disabled> de siempre, con el mismo aspecto.
   */
  const pageHref = (pageIndex: number) => {
    const qs = writeStorefrontCatalogQuery(
      { ...current, page: pageIndex },
      new URLSearchParams(searchParams),
    ).toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  const preparePageNav = (pageIndex: number) => {
    pendingPageTopRef.current = true;
    startNavigation(() => {
      setOptimisticQuery({ ...current, page: pageIndex });
    });
  };

  const paginationLinkClassName = cn(
    buttonVariants({ variant: "outline", size: "icon" }),
    "min-h-9 min-w-9 shrink-0 text-muted-foreground hover:text-foreground",
  );

  useLayoutEffect(() => {
    if (!pendingPageTopRef.current) return;
    pendingPageTopRef.current = false;
    const el = catalogRootRef.current;
    if (!el) return;
    /**
     * La raíz del catálogo debe quedar bajo la pila pegajosa completa
     * (header + banda «Volver» + barra de migas, constantes CSS puras):
     * la barra de filtros se pega exactamente a esa altura, así que el
     * salto de página la deja apoyada en su umbral, sin tapar la banda
     * ni las migas ni quedar tapada por ellas. En móvil la pila real es
     * solo el header (ver `stickyStackHeightPx`).
     */
    const stackHeight = stickyStackHeightPx();
    const top =
      el.getBoundingClientRect().top + window.scrollY - stackHeight;
    window.scrollTo({ top: Math.max(0, top), behavior: "auto" });
  }, [query.page]);

  /**
   * Lista nueva desde su inicio (filtros, orden o vaciado completo):
   * la misma subida al inicio del listado que la de la paginación,
   * pero al confirmarse la lista nueva en el servidor (la `query` del
   * servidor cambia), no al cambiar de página. Antes de pintar, para
   * que el navegador no recorte el scroll contra el final de la lista
   * corta ni pinte el pie primero.
   */
  useLayoutEffect(() => {
    if (!pendingFilterTopRef.current) return;
    pendingFilterTopRef.current = false;
    const el = catalogRootRef.current;
    if (!el) return;
    const stackHeight = stickyStackHeightPx();
    const top =
      el.getBoundingClientRect().top + window.scrollY - stackHeight;
    window.scrollTo({ top: Math.max(0, top), behavior: "auto" });
  }, [query]);

  /**
   * Posición del listado para el regreso (Jose, 2026-12-12): mientras el
   * usuario está en el listado se guarda su `scrollY` por URL exacta
   * (ruta + query, porque la página y los filtros viven en la query), y
   * al hacer clic en una tarjeta se guarda además el slug de ese
   * producto como ancla. Al volver con un paso atrás, el efecto de abajo
   * restaura esa posición; sin este guardado, la restauración nativa se
   * pierde porque el listado se remonta y su altura crece con las
   * imágenes, recortando la posición guardada y dejando la vista arriba.
   */
  const listingHref = useMemo(() => {
    const qs = searchParams;
    /**
     * La clave de esta memoria es la URL CANÓNICA del navegador (sin
     * prefijo de idioma): `usePathname()` devuelve la ruta INTERNA del
     * árbol que sirve la vista (`/es/products…` en el público) y con
     * esa forma la entrada quedaba guardada bajo una clave que ninguna
     * señal de llegada usa — el rastro de `lib/history-trail`, la
     * llegada «pop» persistida y la que los botones «Volver» registran
     * en el clic viven todos en la URL del navegador (`/products…`).
     * `backArrivalKey` exige igualdad exacta, así que en el árbol
     * público la llegada atrás NUNCA casaba con la entrada y la
     * restauración no corría: el «Volver» de la ficha aterrizaba
     * arriba del todo (verificado en sesión viva el 2026-12-17). Es
     * la misma normalización que el ancla de tamaño ya aplicaba al
     * comparar destinos (`stripCatalogLocalePrefix`), llevada a la
     * clave misma para que guardar, leer y casar llegadas compartan
     * un único espacio de URL, el del navegador.
     */
    return stripCatalogLocalePrefix(qs ? `${pathname}?${qs}` : pathname);
  }, [pathname, searchParams]);
  const listingHrefRef = useRef(listingHref);
  listingHrefRef.current = listingHref;

  /**
   * Clave de la llegada «atrás» a `href` que aplica a la entrada
   * guardada, o `null` si no hay ninguna:
   * - `pop:<ts>`: llegada SPA registrada (la «pop» persistida por
   *   `lib/history-trail` o la que los botones «Volver» registran en el
   *   clic), reciente y posterior a la salida del listado.
   * - `bf:<timeOrigin>`: el documento actual ES una travesía atrás/
   *   adelante con recarga completa (el tipo de navegación del propio
   *   documento es `back_forward`). En ese caso el `popstate` pudo
   *   dispararse antes de que existiera cualquier listener y la llegada
   *   persistida nunca se escribió (verificado en vivo: con la ficha
   *   tardando en cargar, la travesía recargaba el documento y la señal
   *   «pop» no existía al correr el intento); el tipo de navegación es
   *   la señal y el origen del documento identifica esa llegada sin
   *   ambigüedad. Solo se honra recién cargado el documento y con una
   *   entrada reciente.
   * La guarda de «ya restaurada» (`restoredFor`) la aplican los
   * consumidores, no esta función.
   */
  const backArrivalKey = (href: string): string | null => {
    const entry = readListingScroll(href);
    if (!entry) return null;
    const arrivals = [readLastPopArrival(), readLastBackArrival()]
      .filter(
        (arrival): arrival is { href: string; at: number } =>
          arrival != null && arrival.href === href,
      )
      .map((arrival) => arrival.at);
    if (arrivals.length > 0) {
      const arrivalAt = Math.max(...arrivals);
      if (
        Date.now() - arrivalAt <= 10 * 60_000 &&
        arrivalAt >= entry.at - 2_000
      ) {
        return `pop:${arrivalAt}`;
      }
    }
    const navEntry = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (
      navEntry?.type === "back_forward" &&
      performance.now() < 20_000 &&
      Date.now() - entry.at <= 30 * 60_000
    ) {
      return `bf:${Math.round(performance.timeOrigin)}`;
    }
    return null;
  };

  useEffect(() => {
    const root = catalogRootRef.current;
    let rafId = 0;
    const savePosition = () => {
      /**
       * Con una restauración de posición pendiente (o recién hecha y
       * aún dentro de la ventana de la llegada), la posición actual
       * puede ser transitoria (el remontaje del listado la deja en 0) y
       * guardarla pisaría la posición buena antes de que la restauración
       * la consuma o justo después de consumida. Sin posición buena que
       * proteger (`y <= 0`) o sin llegada atrás viva, se guarda con
       * normalidad. El guardado del clic en una tarjeta no pasa por
       * aquí: ese sí debe registrar la posición real de salida aunque
       * sea 0.
       */
      const hrefNow = listingHrefRef.current;
      const key = backArrivalKey(hrefNow);
      if (key) {
        const entryNow = readListingScroll(hrefNow);
        if (entryNow && entryNow.y > 0) {
          if (entryNow.restoredFor !== key) return;
          if (window.scrollY === 0) {
            const arrivalAt = key.startsWith("pop:")
              ? Number(key.slice("pop:".length))
              : Date.now();
            if (Date.now() - arrivalAt <= 12_000) return;
          }
        }
      }
      saveListingScroll(hrefNow, window.scrollY);
    };
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        savePosition();
      });
    };
    const onClickCapture = (event: globalThis.MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.("a");
      if (!anchor || (root && !root.contains(anchor))) return;
      const slug = productSlugFromAnchor(anchor);
      if (slug) {
        saveListingScroll(listingHrefRef.current, window.scrollY, slug);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") savePosition();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onClickCapture, true);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", savePosition);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onClickCapture, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", savePosition);
    };
  }, []);

  /**
   * Restauración al volver: SOLO corre cuando la llegada a esta URL
   * exacta es un paso atrás (la llegada «pop» persistida por
   * `lib/history-trail`, la que los botones «Volver» del sitio registran
   * en el clic, o una travesía con recarga completa cuyo tipo de
   * navegación es `back_forward`; ver `backArrivalKey`), es posterior a
   * la última posición guardada y no se ha restaurado ya. Una
   * navegación nueva nunca restaura: el listado arranca arriba como
   * siempre.
   *
   * El intento no puede colgar solo del montaje ni de un efecto con
   * dependencias: al volver, Next conserva la instancia del componente
   * (la URL del listado no cambia) y la re-renderiza cuando llega el
   * refetch del servidor, y ESE remontaje es el que dejaba la vista en 0
   * (verificado en vivo: la posición nativa volvía bien y caía a 0 a los
   * ~200 ms). Por eso el intento se dispara en cada commit del
   * componente, en un sondeo corto tras el montaje y cada `popstate`, y
   * la posición se reaplica en un bucle que gana al remontaje y al
   * crecimiento de la altura mientras cargan las imágenes; si un
   * remontaje tardío vuelve a tumbar la vista tras restaurarla, el
   * bucle se relanza mientras la llegada siga fresca. Si la posición
   * guardada se perdió pisada por un guardado transitorio (la entrada
   * quedó en 0 DESPUÉS de la llegada) o la página quedó más corta que
   * la posición, manda el ancla: la tarjeta del producto que se abrió.
   */
  const restoreTimerRef = useRef<number | null>(null);
  const lastUserIntentAtRef = useRef(0);
  const attemptListingRestoreRef = useRef<() => boolean>(() => false);

  attemptListingRestoreRef.current = () => {
    const href = listingHrefRef.current;
    const entry = readListingScroll(href);
    if (!entry) return false;
    const key = backArrivalKey(href);
    if (!key) return false;

    const startLoop = () => {
      if (restoreTimerRef.current) {
        window.clearInterval(restoreTimerRef.current);
      }
      const startedAt = Date.now();
      let stableChecks = 0;
      let userTookControl = false;
      const onUserIntent = () => {
        userTookControl = true;
      };
      window.addEventListener("wheel", onUserIntent, { passive: true });
      window.addEventListener("touchmove", onUserIntent, { passive: true });
      window.addEventListener("keydown", onUserIntent);
      window.addEventListener("pointerdown", onUserIntent, { passive: true });
      const timer = window.setInterval(() => {
        const maxScroll = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        );
        const target = Math.min(entry.y, maxScroll);
        if (!userTookControl && Math.abs(window.scrollY - target) > 2) {
          window.scrollTo({ top: target, left: 0, behavior: "auto" });
          stableChecks = 0;
        } else if (maxScroll >= entry.y) {
          stableChecks += 1;
        }
        const elapsed = Date.now() - startedAt;
        if (
          userTookControl ||
          (stableChecks >= 5 && maxScroll >= entry.y) ||
          elapsed > 5_000
        ) {
          window.clearInterval(timer);
          window.removeEventListener("wheel", onUserIntent);
          window.removeEventListener("touchmove", onUserIntent);
          window.removeEventListener("keydown", onUserIntent);
          window.removeEventListener("pointerdown", onUserIntent);
          if (restoreTimerRef.current === timer) {
            restoreTimerRef.current = null;
          }
          /** La página quedó más corta que la posición guardada: ancla. */
          if (!userTookControl && maxScroll < entry.y - 80 && entry.slug) {
            scrollToListingProductAnchor(entry.slug);
          } else if (
            !userTookControl &&
            entry.slug &&
            listingCardClippedBySticky(entry.slug)
          ) {
            /**
             * Posición restaurada pero con la tarjeta abierta recortada
             * bajo la pila pegajosa (rondas 25-28): se baja lo justo
             * para que la tarjeta se vea desde su inicio, que es donde
             * el cliente la dejó al tocarla.
             */
            scrollToListingProductAnchor(entry.slug);
          }
        }
      }, 120);
      restoreTimerRef.current = timer;
    };

    if (entry.restoredFor === key) {
      /**
       * Ya restaurada para esta llegada, pero un remontaje tardío (el
       * refetch del servidor puede tardar segundos) volvió a tumbar la
       * vista: el bucle se relanza solo si la vista quedó ARRIBA del
       * todo (la firma del remontaje es scrollY = 0; una posición
       * intermedia es el usuario deslizando y no se toca), la llegada
       * sigue fresca y el usuario no acaba de tomar el control.
       */
      if (restoreTimerRef.current) return true;
      if (entry.y <= 80) return false;
      const arrivalAt = key.startsWith("pop:")
        ? Number(key.slice("pop:".length))
        : Number.NaN;
      const fresh = Number.isFinite(arrivalAt)
        ? Date.now() - arrivalAt <= 12_000
        : performance.now() < 20_000;
      if (!fresh) return false;
      if (Date.now() - lastUserIntentAtRef.current < 1_500) return false;
      if (window.scrollY > 2) return false;
      startLoop();
      return true;
    }

    if (entry.y <= 0) {
      /**
       * La posición se perdió pisada por un guardado transitorio tras
       * la llegada (el remontaje dejó la vista en 0 y ese 0 se guardó
       * encima): solo se acepta como pisada si el guardado es POSTERIOR
       * a la llegada `pop` registrada; entonces manda el ancla, la
       * tarjeta del producto que se abrió.
       */
      if (!entry.slug || !key.startsWith("pop:")) return false;
      const arrivalAt = Number(key.slice("pop:".length));
      if (!Number.isFinite(arrivalAt) || entry.at < arrivalAt) return false;
      markListingScrollRestored(href, key);
      const slug = entry.slug;
      window.setTimeout(() => scrollToListingProductAnchor(slug), 350);
      window.setTimeout(() => scrollToListingProductAnchor(slug), 1_000);
      return true;
    }

    markListingScrollRestored(href, key);
    startLoop();
    return true;
  };

  useLayoutEffect(() => {
    attemptListingRestoreRef.current();
  }, [listingHref]);

  useEffect(() => {
    attemptListingRestoreRef.current();
  });

  /**
   * Consumo del ancla de cambio de tamaño: corre en cada commit hasta
   * que la URL actual es la del cambio y la página nueva ya trae la
   * tarjeta ancla (en el árbol dinámico los productos llegan con el
   * refetch del servidor; en el público, el documento nuevo ya los
   * trae). Al consumirla, la vista se posiciona sobre la tarjeta del
   * último producto visto, con reaplicaciones que ganan al
   * crecimiento de la altura mientras cargan las imágenes; si el
   * usuario toma el control tras el cambio, las reaplicaciones se
   * detienen (la intención registrada DESPUÉS de crear el ancla es la
   * que manda: la del propio clic en el selector es anterior y no
   * cuenta).
   *
   * La guarda que faltaba (segunda reapertura del 2026-12-17): el
   * intento exigía la URL destino y que la tarjeta ancla estuviera en
   * `products`, pero el producto ancla está en las DOS listas por
   * construcción (es el último de la página vieja y cae dentro de la
   * nueva), así que un commit con la URL ya cambiada y los datos del
   * servidor todavía viejos —la ventana que este mismo componente
   * documenta para la query optimista: la URL refleja el cambio
   * mientras el servidor devuelve la página nueva— consumía y
   * BORRABA el ancla contra la lista vieja, posicionando sobre la
   * misma tarjeta que el usuario ya veía. El único rescate eran las
   * reaplicaciones fijas hasta los 2 s, y la página destino de 100 es
   * la más lenta que sirve el catálogo (del orden de 1–1,6 s solo de
   * escaneo del RPC, medido en este mismo reporte, más la
   * hidratación): si pintaba después de la última reaplicación, ya no
   * quedaba ancla y la vista se asentaba arriba de la lista larga.
   * En el sentido contrario (100 → 20) la página destino es la más
   * rápida y la reaplicación de los 350 ms caía ya sobre la lista
   * nueva: por eso el ancla funcionaba en un sentido y no en el otro,
   * y por eso el fallo era intermitente (dependía de la latencia).
   * Ahora el consumo exige además que la `query` DEL SERVIDOR de la
   * página renderizada sea ya la destino (tamaño y página del
   * ancla): con los datos viejos no se consume ni se borra nada, el
   * ancla sobrevive a la ventana de transición y se aplica sobre la
   * lista real en cuanto pinta, y las reaplicaciones se extienden a
   * 5 s para ganar también a la hidratación de la lista larga.
   */
  const attemptSizeAnchorRef = useRef<() => boolean>(() => false);

  attemptSizeAnchorRef.current = () => {
    const entry = readSizeAnchor();
    if (!entry) return false;
    if (Date.now() - entry.at > SIZE_ANCHOR_MAX_AGE_MS) {
      clearSizeAnchor();
      return false;
    }
    if (
      stripCatalogLocalePrefix(entry.href) !==
      stripCatalogLocalePrefix(listingHrefRef.current)
    ) {
      return false;
    }
    if (query.pageSize !== entry.pageSize || query.page !== entry.page) {
      /**
       * La URL ya es la destino pero la página renderizada sigue
       * siendo la anterior (su `query` de servidor no ha cambiado):
       * NO consumir. El ancla queda guardada para el commit en el que
       * la lista destino pinte de verdad.
       */
      return false;
    }
    if (!products.some((product) => product.slug === entry.slug)) {
      return false;
    }
    clearSizeAnchor();
    const slug = entry.slug;
    scrollToListingProductAnchor(slug);
    for (const delay of [350, 1_000, 2_000, 3_500, 5_000]) {
      window.setTimeout(() => {
        if (lastUserIntentAtRef.current > entry.at + 300) return;
        scrollToListingProductAnchor(slug);
      }, delay);
    }
    return true;
  };

  useEffect(() => {
    attemptSizeAnchorRef.current();
  });

  /**
   * El mismo intento ANTES del primer pintado cuando la URL destino
   * ya trae sus productos (el documento nuevo del árbol público llega
   * renderizado del servidor): con el intento solo en efectos
   * ordinarios, el navegador pintaba primero la vista recortada al
   * final de la página corta (el pie) y el ancla corregía después,
   * que es el «aterriza primero en el footer» de las rondas nocturnas
   * del 2026-12-17.
   */
  useLayoutEffect(() => {
    attemptSizeAnchorRef.current();
  }, [listingHref]);

  useEffect(() => {
    /**
     * La señal de llegada puede aparecer DESPUÉS de los primeros
     * commits del regreso: la llegada «pop» la persiste otro listener
     * durante el mismo `popstate` y el remontaje del listado corre
     * antes (verificado en vivo: los commits del regreso precedían a la
     * persistencia por decenas de ms, y el listener `popstate` propio
     * se registra en este montaje, cuando el `popstate` del regreso ya
     * ocurrió). Por eso, además de los intentos por commit, un sondeo
     * corto tras cada montaje y cada `popstate` reintenta hasta que la
     * señal exista; las guardas del intento lo hacen inocuo cuando no
     * hay nada que restaurar.
     */
    const onUserIntent = () => {
      lastUserIntentAtRef.current = Date.now();
    };
    window.addEventListener("wheel", onUserIntent, { passive: true });
    window.addEventListener("touchmove", onUserIntent, { passive: true });
    window.addEventListener("keydown", onUserIntent);
    window.addEventListener("pointerdown", onUserIntent, { passive: true });
    let poller: number | null = null;
    const startPolling = () => {
      if (poller) window.clearInterval(poller);
      const pollStartedAt = Date.now();
      poller = window.setInterval(() => {
        attemptListingRestoreRef.current();
        if (Date.now() - pollStartedAt > 4_000) {
          if (poller) window.clearInterval(poller);
          poller = null;
        }
      }, 150);
    };
    startPolling();
    const onPopState = () => {
      startPolling();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("wheel", onUserIntent);
      window.removeEventListener("touchmove", onUserIntent);
      window.removeEventListener("keydown", onUserIntent);
      window.removeEventListener("pointerdown", onUserIntent);
      window.removeEventListener("popstate", onPopState);
      if (poller) window.clearInterval(poller);
      if (restoreTimerRef.current) {
        window.clearInterval(restoreTimerRef.current);
        restoreTimerRef.current = null;
      }
    };
  }, []);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (current.q.trim()) n += 1;
    if (current.brandIds.length > 0) n += 1;
    if (current.categoryIds.length > 0) n += 1;
    if (current.specificIds.length > 0) n += 1;
    if (priceMin.trim() || priceMax.trim()) n += 1;
    if (current.stock.length > 0) n += 1;
    if (current.discountOnly) n += 1;
    return n;
  }, [current, priceMin, priceMax]);

  /**
   * Total que se anuncia en el encabezado cuando NO hay filtros ni
   * búsqueda: el de la paginación (`filteredCount`, la misma fuente
   * que pinta «Mostrando 1–20 de N»). El total de facetas venía de
   * otro RPC y difería en 1 (3,939 contra 3,938), y el cliente veía
   * dos totales distintos para la misma lista (ronda UX 30,
   * 2026-12-17). Con filtros activos se conserva el de facetas como
   * «en total», que es otro dato.
   */
  const displayTotalProducts =
    activeFilterCount === 0 ? filteredCount : totalProducts;

  /**
   * «Limpiar filtros» limpia SOLO los filtros: conserva el orden elegido,
   * el texto buscado y el tamaño de página. Antes navegaba a la consulta
   * por defecto entera y el orden volvía a «Destacados» sin avisar, aunque
   * el cliente solo quería quitar un filtro (UX ronda 21, 2026-12-17).
   */
  const clearFilters = () => {
    setPriceDraft(null);
    navigate({
      ...current,
      brandIds: [],
      categoryIds: [],
      specificIds: [],
      priceMin: "",
      priceMax: "",
      stock: [],
      discountOnly: false,
      page: 0,
    });
  };

  /** Escape del estado vacío: ver todo el catálogo, sin búsqueda ni filtros. */
  const clearAllCatalog = () => {
    setPriceDraft(null);
    pendingFilterTopRef.current = true;
    navigate({ ...STOREFRONT_CATALOG_DEFAULT_QUERY, pageSize: current.pageSize });
  };

  const toggleBrand = (id: string) => {
    updateFilters({ brandIds: toggleInList(current.brandIds, id) });
  };

  const toggleCategory = (id: string) => {
    updateFilters({ categoryIds: toggleInList(current.categoryIds, id) });
  };

  const toggleSpecificCharacteristic = (id: string) => {
    updateFilters({ specificIds: toggleInList(current.specificIds, id) });
  };

  const toggleFilterSection = (key: FilterSectionKey) => {
    setExpandedSections((prev) => {
      if (prev[key] && sectionHasActiveSelection(key)) return prev;
      return { ...prev, [key]: !prev[key] };
    });
  };

  const toggleStockFilter = (key: StockFilterKey) => {
    updateFilters({ stock: toggleInList(current.stock, key) });
  };

  const handleMinSliderChange = (next: number) => {
    const bounded = clamp(next, sliderMinBound, sliderMaxValue);
    setPriceMin(String(bounded));
  };

  const handleMaxSliderChange = (next: number) => {
    const bounded = clamp(next, sliderMinValue, sliderMaxBound);
    setPriceMax(String(bounded));
  };

  return (
    /**
     * Zona dinámica protegida contra el traductor automático del navegador:
     * Chrome Translate reescribe los nodos de texto que React administra y,
     * al re-renderizar el listado (p. ej. pasar de 20 a 50 por página), React
     * explota con NotFoundError (removeChild/insertBefore) y cae en el
     * error boundary. Con `notranslate` el traductor no toca esta zona; el
     * sitio ya ofrece ES/EN con su propio selector de idioma.
     */
    <div className="mt-2 notranslate" ref={catalogRootRef} translate="no">
      <div
        data-catalog-toolbar
        className={cn(
          "gc-m-unstick sticky z-40 -mx-4 mb-2 flex flex-col gap-3 bg-background px-4 py-3 sm:-mx-6 sm:flex-row sm:items-center sm:px-6 lg:-mx-8 lg:px-8 lg:py-4",
          "top-[calc(var(--site-header-height)+var(--site-back-band-height)+var(--site-crumb-bar-height))]",
        )}
      >
        <div
          className={cn(
            "flex flex-wrap items-center",
            activeFilterCount > 0 ? "gap-1 sm:gap-3" : "gap-3",
          )}
        >
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="outline"
              className="h-11 gap-2 rounded-xl border-border/80 bg-card px-4 text-sm font-semibold shadow-sm transition hover:bg-muted/50"
              onClick={() => setPanelOpen(true)}
              aria-expanded={panelOpen}
              aria-controls="storefront-filters-panel"
            >
              <Filter
                className="h-4 w-4 shrink-0"
                strokeWidth={2}
                aria-hidden
              />
              {activeFilterCount === 0
                ? t("storefront.catalog.filterIdle")
                : activeFilterCount === 1
                  ? t("storefront.catalog.filterWithCount").replace(
                      "{count}",
                      String(activeFilterCount),
                    )
                  : t("storefront.catalog.filtersWithCount").replace(
                      "{count}",
                      String(activeFilterCount),
                    )}
            </Button>
            {activeFilterCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 rounded-xl border-border/80 bg-card shadow-sm transition hover:bg-muted/50"
                onClick={clearFilters}
                title={t("storefront.catalog.clearFilters")}
                aria-label={t("storefront.catalog.clearFilters")}
              >
                <FilterX className="h-4 w-4" aria-hidden />
              </Button>
            ) : null}
          </div>
          <p className="text-sm font-medium text-muted-foreground">
            {activeFilterCount > 0 ? (
              <>
                {`${filteredCount} ${filteredCount === 1 ? t("storefront.catalog.productOne") : t("storefront.catalog.productMany")}`}
                <span className="text-muted-foreground/70">
                  {` (${totalProducts} ${t("storefront.catalog.countTotalSuffix")})`}
                </span>
              </>
            ) : (
              `${displayTotalProducts} ${displayTotalProducts === 1 ? t("storefront.catalog.productOne") : t("storefront.catalog.productMany")}`
            )}
          </p>
        </div>

        <div className="hidden w-full items-center gap-2 sm:ml-auto sm:flex sm:w-auto">
          <Label
            htmlFor="toolbar-sort"
            className="whitespace-nowrap text-sm font-medium"
          >
            {t("storefront.catalog.sortBy")}
          </Label>
          <div
            className="min-w-0 flex-1 sm:flex-none"
            style={{ width: `${sortSelectWidthCh}ch` }}
          >
            <Select<SortOption, false>
              instanceId="toolbar-sort"
              inputId="toolbar-sort"
              styles={appSelectStyles}
              options={sortOptions}
              value={
                sortOptions.find((option) => option.value === current.sort) ??
                sortOptions[0]
              }
              onChange={(option) => {
                if (option) updateFilters({ sort: option.value });
              }}
              isClearable={false}
              isSearchable={false}
              noOptionsMessage={() => t("storefront.catalog.noOptions")}
            />
          </div>
        </div>
      </div>

      <SlideOver
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        title={t("storefront.catalog.slideOverTitle")}
        description={t("storefront.catalog.slideOverDescription")}
        side="left"
        contentAriaLabel={t("storefront.catalog.slideOverContentAria")}
        footer={
          <SlideOverFooter className="justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                clearFilters();
              }}
            >
              {t("storefront.catalog.clear")}
            </Button>
            <Button type="button" onClick={() => setPanelOpen(false)}>
              {t("storefront.catalog.viewResults")}
            </Button>
          </SlideOverFooter>
        }
      >
        <div id="storefront-filters-panel" className="space-y-5">
          <section
            className={cn(
              adminSlideOverSectionClassName,
              "sm:hidden",
              /* Separa de Precio en móvil; Precio usa !mt-0 y no recibe el gap del panel */
              "mb-5",
            )}
            aria-label={t("storefront.catalog.sortSectionAria")}
          >
            <header className="space-y-1">
              <h2 className="text-sm font-semibold tracking-wide text-foreground">
                {t("storefront.catalog.sortSectionTitle")}
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t("storefront.catalog.sortSectionDescription")}
              </p>
            </header>
            <div className="mt-4 space-y-2">
              <Label
                htmlFor="filter-sort-mobile"
                className="text-sm font-medium"
              >
                {t("storefront.catalog.criterion")}
              </Label>
              <Select<SortOption, false>
                instanceId="filter-sort-mobile"
                inputId="filter-sort-mobile"
                menuPosition="fixed"
                styles={catalogSlideOverSelectStyles}
                options={sortOptions}
                value={
                  sortOptions.find((option) => option.value === current.sort) ??
                  sortOptions[0]
                }
                onChange={(option) => {
                  if (option) updateFilters({ sort: option.value });
                }}
                isClearable={false}
                isSearchable={false}
                noOptionsMessage={() => t("storefront.catalog.noOptions")}
                className="w-full"
              />
            </div>
          </section>

          {categoryOptions.length > 0 ? (
            <FilterPanelSection
              className={cn(adminSlideOverSectionClassName, "!mt-0")}
              title={t("storefront.catalog.category")}
              description={t("storefront.catalog.categoryDescription")}
              isOpen={expandedSections.category}
              onToggle={() => toggleFilterSection("category")}
            >
              <div className={adminSlideOverNestedScrollClassName}>
                {categoryOptions.map(({ id, name }) => (
                  <div
                    key={id}
                    className="rounded-lg border border-border/60 p-3"
                  >
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={current.categoryIds.includes(id)}
                        onChange={() => toggleCategory(id)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary focus:ring-primary"
                      />
                      <span className="text-sm font-medium leading-snug text-foreground">
                        {name}
                      </span>
                    </label>
                  </div>
                ))}
              </div>
            </FilterPanelSection>
          ) : null}

          {/* <section className={adminSlideOverSectionClassName}>
            <header className="space-y-1">
              <h2 className="text-sm font-semibold tracking-wide text-foreground">
                Búsqueda y orden
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Filtra por texto y elige cómo ordenar los resultados.
              </p>
            </header>
            <div className="grid grid-cols-1 gap-4">
              <div className="space-y-2">
                <Label htmlFor="filter-search" className="text-sm font-medium">
                  Buscar
                </Label>
                <Input
                  id="filter-search"
                  placeholder="Nombre o marca…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  autoComplete="off"
                  className={adminServiceLikeInputClassName}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="filter-sort" className="text-sm font-medium">
                  Ordenar por
                </Label>
                <Select<SortOption, false>
                  instanceId="filter-sort"
                  inputId="filter-sort"
                  styles={appSelectStyles}
                  options={sortOptions}
                  value={
                    sortOptions.find((option) => option.value === current.sort) ??
                    sortOptions[0]
                  }
                  onChange={(option) => {
                    if (option) updateFilters({ sort: option.value });
                  }}
                  isClearable={false}
                  isSearchable={false}
                />
              </div>
            </div>
          </section> */}

          {brandOptions.length > 0 ? (
            <FilterPanelSection
              className={adminSlideOverSectionClassName}
              title={t("storefront.catalog.brand")}
              description={t("storefront.catalog.brandDescription")}
              isOpen={expandedSections.brand}
              onToggle={() => toggleFilterSection("brand")}
            >
              <div className={adminSlideOverNestedScrollClassName}>
                {brandOptions.map(({ id, name }) => (
                  <div
                    key={id}
                    className="rounded-lg border border-border/60 p-3"
                  >
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={current.brandIds.includes(id)}
                        onChange={() => toggleBrand(id)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary focus:ring-primary"
                      />
                      <span className="text-sm font-medium leading-snug text-foreground">
                        {name}
                      </span>
                    </label>
                  </div>
                ))}
              </div>
            </FilterPanelSection>
          ) : null}

          <FilterPanelSection
            className={adminSlideOverSectionClassName}
            title={t("storefront.catalog.price")}
            description={t("storefront.catalog.priceDescription")}
            isOpen={expandedSections.price}
            onToggle={() => toggleFilterSection("price")}
          >
            <div className="space-y-2">
              <div className="rounded-xl border border-border/60 bg-card/60 px-4 py-4 shadow-sm">
                <div className="relative h-6">
                  <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-muted" />
                  <div
                    className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-primary/85"
                    style={{
                      left: `${sliderStartPercent}%`,
                      right: `${100 - sliderEndPercent}%`,
                    }}
                  />
                  <input
                    type="range"
                    min={sliderMinBound}
                    max={sliderMaxBound}
                    step={1}
                    value={sliderMinValue}
                    disabled={!hasPriceRange}
                    onChange={(e) =>
                      handleMinSliderChange(Number(e.target.value))
                    }
                    className="pointer-events-none absolute inset-0 h-6 w-full appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:mt-[-5px] [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-primary/30 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-md [&::-moz-range-track]:h-1.5 [&::-moz-range-track]:bg-transparent [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-primary/30 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-md disabled:opacity-50"
                    aria-label={t("storefront.catalog.priceMinSliderAria")}
                  />
                  <input
                    type="range"
                    min={sliderMinBound}
                    max={sliderMaxBound}
                    step={1}
                    value={sliderMaxValue}
                    disabled={!hasPriceRange}
                    onChange={(e) =>
                      handleMaxSliderChange(Number(e.target.value))
                    }
                    className="pointer-events-none absolute inset-0 h-6 w-full appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:mt-[-5px] [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-primary/30 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-md [&::-moz-range-track]:h-1.5 [&::-moz-range-track]:bg-transparent [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-primary/30 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-md disabled:opacity-50"
                    aria-label={t("storefront.catalog.priceMaxSliderAria")}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    {t("storefront.catalog.priceFrom").replace(
                      "{value}",
                      String(sliderMinBound),
                    )}
                  </span>
                  <span>
                    {t("storefront.catalog.priceTo").replace(
                      "{value}",
                      String(sliderMaxBound),
                    )}
                  </span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label
                  htmlFor="filter-price-min"
                  className="text-sm font-medium"
                >
                  {t("storefront.catalog.priceMinLabel")}
                </Label>
                <Input
                  id="filter-price-min"
                  inputMode="decimal"
                  placeholder={
                    priceBounds.min ? String(Math.floor(priceBounds.min)) : "0"
                  }
                  value={priceMin}
                  onChange={(e) => setPriceMin(e.target.value)}
                  className={adminServiceLikeInputClassName}
                />
              </div>
              <div className="space-y-2">
                <Label
                  htmlFor="filter-price-max"
                  className="text-sm font-medium"
                >
                  {t("storefront.catalog.priceMaxLabel")}
                </Label>
                <Input
                  id="filter-price-max"
                  inputMode="decimal"
                  placeholder={
                    priceBounds.max
                      ? String(Math.ceil(priceBounds.max))
                      : t("storefront.catalog.pricePlaceholderDash")
                  }
                  value={priceMax}
                  onChange={(e) => setPriceMax(e.target.value)}
                  className={adminServiceLikeInputClassName}
                />
              </div>
            </div>
          </FilterPanelSection>

          {specificOptionsByGeneral.length > 0 ? (
            <FilterPanelSection
              className={adminSlideOverSectionClassName}
              title={t("storefront.catalog.specificTitle")}
              description={t("storefront.catalog.specificDescription")}
              isOpen={expandedSections.specific}
              onToggle={() => toggleFilterSection("specific")}
            >
              <div className="space-y-5">
                {specificOptionsByGeneral.map((group) => (
                  <div key={group.generalId} className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {group.generalName}
                    </h3>
                    <div className={adminSlideOverNestedScrollClassName}>
                      {group.specifics.map(({ id, name }) => (
                        <div
                          key={id}
                          className="rounded-lg border border-border/60 p-3"
                        >
                          <label className="flex cursor-pointer items-start gap-3">
                            <input
                              type="checkbox"
                              checked={current.specificIds.includes(id)}
                              onChange={() => toggleSpecificCharacteristic(id)}
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary focus:ring-primary"
                            />
                            <span className="text-sm font-medium leading-snug text-foreground">
                              {name}
                            </span>
                          </label>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </FilterPanelSection>
          ) : null}

          <FilterPanelSection
            className={adminSlideOverSectionClassName}
            title={t("storefront.catalog.availability")}
            description={t("storefront.catalog.availabilityDescription")}
            isOpen={expandedSections.stock}
            onToggle={() => toggleFilterSection("stock")}
          >
            <div className="space-y-2">
              <div className="rounded-lg border border-border/60 p-3">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={current.stock.includes("in_stock")}
                    onChange={() => toggleStockFilter("in_stock")}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary focus:ring-primary"
                  />
                  <span className="block text-sm font-medium text-foreground">
                    {t("storefront.catalog.stockInStock")}
                  </span>
                </label>
              </div>
              <div className="rounded-lg border border-border/60 p-3">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={current.stock.includes("low")}
                    onChange={() => toggleStockFilter("low")}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary focus:ring-primary"
                  />
                  <span className="block text-sm font-medium text-foreground">
                    {t("storefront.catalog.stockLow")}
                  </span>
                </label>
              </div>
              <div className="rounded-lg border border-border/60 p-3">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={current.stock.includes("out")}
                    onChange={() => toggleStockFilter("out")}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary focus:ring-primary"
                  />
                  <span className="block text-sm font-medium text-foreground">
                    {t("storefront.catalog.stockOut")}
                  </span>
                </label>
              </div>
            </div>
          </FilterPanelSection>

          <FilterPanelSection
            className={adminSlideOverSectionClassName}
            title={t("storefront.catalog.offers")}
            description={t("storefront.catalog.offersDescription")}
            isOpen={expandedSections.offers}
            onToggle={() => toggleFilterSection("offers")}
          >
            <div className="rounded-lg border border-border/60 p-3">
              <label
                htmlFor="filter-discount"
                className="flex cursor-pointer items-start gap-3"
              >
                <input
                  id="filter-discount"
                  type="checkbox"
                  checked={current.discountOnly}
                  onChange={(e) => updateFilters({ discountOnly: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary focus:ring-primary"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground">
                    {t("storefront.catalog.discountOnly")}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t("storefront.catalog.discountOnlyHint")}
                  </span>
                </span>
              </label>
            </div>
          </FilterPanelSection>
        </div>
      </SlideOver>

      {filteredCount === 0 && totalProducts > 0 ? (
        current.q.trim() ? (
          // Sin resultados para una BÚSQUEDA de texto (auditoría UX
          // 2026-12-14): el mensaje genérico de «filtros» confundía
          // (el cliente no filtró nada, buscó) y la única salida era
          // borrar. Ahora el bloque nombra la búsqueda, sugiere
          // probar con otro término y ofrece las dos salidas reales:
          // ver todo el catálogo o buscar por foto.
          <div className="rounded-2xl border border-dashed border-border/60 bg-muted/70 px-6 py-12 text-center">
            <p className="text-base font-semibold text-foreground">
              {t("header.search.emptyTitle")}: «{current.q.trim()}»
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              {t("header.search.emptyDescription")}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={clearAllCatalog}
                className="font-semibold text-black underline underline-offset-2 hover:text-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2"
              >
                {t("storefront.catalog.emptyFilteredClear")}
              </button>
              <Link
                href="/image-search"
                className="font-semibold text-black underline underline-offset-2 hover:text-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2"
              >
                {t("storefront.imageSearch.pageTitle")}
              </Link>
            </div>
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-border/60 bg-muted/70 px-6 py-12 text-center text-sm text-muted-foreground">
            {t("storefront.catalog.emptyFiltered")}{" "}
            <button
              type="button"
              onClick={clearAllCatalog}
              className="font-semibold text-black underline underline-offset-2 hover:text-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2"
            >
              {t("storefront.catalog.emptyFilteredClear")}
            </button>
          </p>
        )
      ) : (
        <>
          <div
            aria-busy={isNavigating}
            className={cn(
              "transition-opacity",
              isNavigating && "pointer-events-none opacity-60",
            )}
          >
            <StorefrontProductGrid
              products={products}
              priceTier={priceTier}
              prioritizeFirstImage
              staticQueryString={staticQueryString}
            />
          </div>
          {filteredCount > 0 ? (
            <nav
              className={cn("mt-8 border-t border-border/80 pt-4")}
              aria-label={t("storefront.catalog.paginationNavAria")}
            >
              <div className="flex min-w-0 flex-col gap-4 xl:flex-row xl:items-start xl:justify-between xl:gap-6">
                <p
                  role="status"
                  className="min-w-0 text-sm leading-relaxed text-muted-foreground"
                >
                  {filteredCount === 0 ? (
                    t("storefront.catalog.noProducts")
                  ) : (
                    <>
                      {t("storefront.catalog.showing")}{" "}
                      <span className="tabular-nums font-medium text-foreground">
                        {startRow}–{endRow}
                      </span>{" "}
                      {t("storefront.catalog.rangeTo")}{" "}
                      <span className="tabular-nums font-medium text-foreground">
                        {filteredCount}
                      </span>{" "}
                      {filteredCount === 1
                        ? t("storefront.catalog.productOne")
                        : t("storefront.catalog.productMany")}
                      <span className="mx-1.5 text-muted-foreground/70">·</span>
                      {t("storefront.catalog.pageWord")}{" "}
                      <span className="tabular-nums font-medium text-foreground">
                        {safePageIndex + 1}
                      </span>{" "}
                      {t("storefront.catalog.pageOf")}{" "}
                      <span className="tabular-nums font-medium text-foreground">
                        {totalPages}
                      </span>
                    </>
                  )}
                </p>

                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-x-6 sm:gap-y-3 xl:shrink-0">
                  <div
                    className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap"
                    role="group"
                    aria-labelledby={`${pageSizeSelectId}-label`}
                  >
                    <label
                      id={`${pageSizeSelectId}-label`}
                      htmlFor={`${pageSizeSelectId}-input`}
                      className="max-w-full text-sm leading-snug text-muted-foreground sm:whitespace-nowrap"
                    >
                      {t("storefront.catalog.productsPerPage")}
                    </label>
                    <Select<PageSizeOption, false>
                      instanceId={pageSizeSelectId}
                      inputId={`${pageSizeSelectId}-input`}
                      aria-labelledby={`${pageSizeSelectId}-label`}
                      isSearchable={false}
                      isClearable={false}
                      options={pageSizeSelectOptions}
                      value={pageSizeValue}
                      menuPlacement="top"
                      onChange={(opt) => {
                        if (opt) {
                          // El tamaño elegido se recuerda entre sesiones
                          // (lib/catalog-prefs).
                          saveCatalogPrefs({ pageSize: opt.value });
                          changePageSize(opt.value);
                        }
                      }}
                      styles={appToolbarSelectStyles}
                      className="min-w-[62px] shrink-0"
                    />
                  </div>

                  <div
                    className="flex items-center gap-1"
                    role="group"
                    aria-label={t("storefront.catalog.paginationGroupAria")}
                  >
                    {canPrev ? (
                      <Link
                        href={pageHref(0)}
                        scroll={false}
                        onClick={() => preparePageNav(0)}
                        className={paginationLinkClassName}
                        aria-label={t("storefront.catalog.firstPageAria")}
                        title={t("storefront.catalog.firstPageTitle")}
                      >
                        <ChevronsLeft className="h-4 w-4" aria-hidden />
                      </Link>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="min-h-9 min-w-9 shrink-0 text-muted-foreground hover:text-foreground"
                        disabled
                        aria-label={t("storefront.catalog.firstPageAria")}
                        title={t("storefront.catalog.firstPageTitle")}
                      >
                        <ChevronsLeft className="h-4 w-4" aria-hidden />
                      </Button>
                    )}
                    {canPrev ? (
                      <Link
                        href={pageHref(Math.max(0, safePageIndex - 1))}
                        scroll={false}
                        onClick={() =>
                          preparePageNav(Math.max(0, safePageIndex - 1))
                        }
                        className={paginationLinkClassName}
                        aria-label={t("storefront.catalog.prevPageAria")}
                        title={t("storefront.catalog.prevPageTitle")}
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden />
                      </Link>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="min-h-9 min-w-9 shrink-0 text-muted-foreground hover:text-foreground"
                        disabled
                        aria-label={t("storefront.catalog.prevPageAria")}
                        title={t("storefront.catalog.prevPageTitle")}
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden />
                      </Button>
                    )}
                    {canNext ? (
                      <Link
                        href={pageHref(
                          Math.min(totalPages - 1, safePageIndex + 1),
                        )}
                        scroll={false}
                        onClick={() =>
                          preparePageNav(
                            Math.min(totalPages - 1, safePageIndex + 1),
                          )
                        }
                        className={paginationLinkClassName}
                        aria-label={t("storefront.catalog.nextPageAria")}
                        title={t("storefront.catalog.nextPageTitle")}
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden />
                      </Link>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="min-h-9 min-w-9 shrink-0 text-muted-foreground hover:text-foreground"
                        disabled
                        aria-label={t("storefront.catalog.nextPageAria")}
                        title={t("storefront.catalog.nextPageTitle")}
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden />
                      </Button>
                    )}
                    {canNext ? (
                      <Link
                        href={pageHref(Math.max(0, totalPages - 1))}
                        scroll={false}
                        onClick={() =>
                          preparePageNav(Math.max(0, totalPages - 1))
                        }
                        className={paginationLinkClassName}
                        aria-label={t("storefront.catalog.lastPageAria")}
                        title={t("storefront.catalog.lastPageTitle")}
                      >
                        <ChevronsRight className="h-4 w-4" aria-hidden />
                      </Link>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="min-h-9 min-w-9 shrink-0 text-muted-foreground hover:text-foreground"
                        disabled
                        aria-label={t("storefront.catalog.lastPageAria")}
                        title={t("storefront.catalog.lastPageTitle")}
                      >
                        <ChevronsRight className="h-4 w-4" aria-hidden />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
