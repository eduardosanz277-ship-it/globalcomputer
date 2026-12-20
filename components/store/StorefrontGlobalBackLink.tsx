"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import {
  commitHistoryBackStep,
  recordBackStepArrival,
} from "@/lib/history-trail";
import { consumeWizardStepBack } from "@/lib/wizard-step-history";
import {
  canGoBackInternally,
  scrollStorefrontToPageTop,
  resolveHistoryBackTarget,
  storefrontLogicalParentHref,
} from "@/lib/storefront-product-nav";
import { cn } from "@/utils/cn";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";

/**
 * Principio de usabilidad de Jose (2026-11-29): el botón «Volver» paso a
 * paso debe estar vivo en TODO el sitio. Este componente se monta una sola
 * vez en el layout raíz y cubre todas las vistas del storefront que no
 * traen su propio «Volver», con la misma lógica de rastro real que
 * `StorefrontListingBackLink` (historial interno un paso por toque y
 * registro de llegada `gc:last-back-arrival` para que la restauración del
 * menú «Categorías» funcione también desde estas páginas).
 *
 * No se muestra donde no hay paso atrás con sentido o ya existe el suyo:
 * - La página principal (no hay paso anterior dentro del sitio).
 * - La ficha de producto (`StorefrontProductBackLink`).
 * - Los listados de marca y el catálogo `/products`
 *   (`StorefrontListingBackLink`).
 * - Las pantallas sin cabecera comercial (admin, login, registro, auth) y
 *   `/dashboard`, que es una redirección pura.
 * - Los cierres de flujo del carrito (éxito de pedido y de cotización):
 *   volver ahí regresaría a un paso ya completado.
 */
function shouldShowGlobalBackLink(rawPathname: string | null): boolean {
  if (!rawPathname) return false;
  /**
   * El árbol (pub) sirve las mismas vistas bajo /es o /en: sin quitar el
   * prefijo de idioma, la portada localizada no calzaba con «/» y la banda
   * «Volver» aparecía en la home, donde no hay paso atrás (cazado en la
   * ronda UX del 2026-12-17). Se normaliza SOLO para decidir si se pinta;
   * el destino de respaldo sigue usando la ruta real.
   */
  const pathname =
    rawPathname.replace(/^\/(?:es|en)(?=\/|$)/, "") || "/";
  if (pathname === "/") return false;
  if (pathname.startsWith("/admin")) return false;
  if (pathname.startsWith("/login")) return false;
  if (pathname.startsWith("/register")) return false;
  if (pathname.startsWith("/auth")) return false;
  if (pathname === "/dashboard") return false;
  if (pathname === "/cart/success") return false;
  if (pathname === "/cart/quote-success") return false;
  /** Catálogo general: trae su propio «Volver» (SearchResultsPage). */
  if (pathname === "/products") return false;
  /** Ficha de producto: trae su propio «Volver». */
  if (/^\/products\/(?!featured$|offers$)[^/]+$/.test(pathname)) return false;
  /** Listados de marca (general y por tipo): traen su propio «Volver». */
  if (/^\/brands\/[^/]+(\/[^/]+)?$/.test(pathname)) return false;
  return true;
}

/** Sin cabecera comercial (área de cuenta) la banda no necesita el desfase. */
function hasMarketingHeader(pathname: string): boolean {
  return !pathname.startsWith("/profile");
}

/**
 * Guarda de unicidad de la banda, segunda versión (Jose la volvió a ver
 * duplicada el 2026-12-16 20:13, en escritorio y tras recargar, en la
 * página del asistente tras un envío con éxito).
 *
 * Por qué falló la primera guarda (commit 3ff6278): el registro de
 * instancias vivía en el estado del MÓDULO, y los dos árboles raíz
 * ((main) y (pub)) cargan este componente desde paquetes JS separados:
 * cada copia del módulo tiene su propio registro, así que cuando ambas
 * instancias conviven en el mismo documento cada una se cree la primera
 * y pinta su banda. La prueba de entonces montó dos raíces React pero
 * con UNA sola copia del módulo, por eso pasó y no cazó el fallo real.
 * Lo mismo ocurre si en el documento queda una banda huérfana (HTML de
 * un árbol que React ya no gobierna): la instancia nueva no la veía en
 * ningún registro y pintaba la segunda.
 *
 * La unicidad se decide ahora contra lo ÚNICO que comparten todos los
 * paquetes y raíces del documento: el propio DOM y un registro colgado
 * de `window` (`window.__gcBackBand`). Protocolo:
 * - Cada instancia recibe un id único tomado del contador compartido.
 * - La dueña actual queda registrada en el estado compartido y su
 *   elemento lleva el atributo `data-gc-global-back-band-owner` con su
 *   id, para poder localizarla en el DOM.
 * - Al montarse, una instancia arbitra ANTES de pintar (efecto de
 *   layout): si ya existe en el documento otra banda (la de una dueña
 *   viva o una huérfana), no pinta la suya.
 * - Nunca cero bandas: si la dueña se desmonta, libera el registro y
 *   avisa por un evento de `window`; las instancias en espera rearbitran
 *   y una toma el relevo. Un `MutationObserver` cubre el caso en que el
 *   elemento de la dueña (o la huérfana) desaparezca del DOM sin que su
 *   instancia llegue a liberar (limpieza hecha por el otro árbol), con
 *   una gracia breve antes de robar el relevo para no chocar con una
 *   dueña que acaba de reclamar y cuyo elemento aún no se pinta.
 * La guarda solo decide si ESTA copia se pinta: no toca la lógica del
 * botón (historial interno ni ruta de respaldo).
 */
const BACK_BAND_SELECTOR = "[data-gc-global-back-band]";
const BACK_BAND_OWNER_ATTR = "data-gc-global-back-band-owner";
const BACK_BAND_RELEASED_EVENT = "gc-back-band-released";

type GcBackBandShared = {
  seq: number;
  ownerId: string | null;
};

function getBackBandShared(): GcBackBandShared {
  const w = window as unknown as { __gcBackBand?: GcBackBandShared };
  if (!w.__gcBackBand) {
    w.__gcBackBand = { seq: 0, ownerId: null };
  }
  return w.__gcBackBand;
}

/** En el servidor no hay layout effects; en el cliente arbitran antes de pintar. */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function StorefrontGlobalBackLink() {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const show = shouldShowGlobalBackLink(pathname);
  const [isOwner, setIsOwner] = useState(true);
  const instanceIdRef = useRef<string | null>(null);
  const bandRef = useRef<HTMLDivElement | null>(null);
  const lastHandledAtRef = useRef(0);

  useIsomorphicLayoutEffect(() => {
    if (!show) return;
    const shared = getBackBandShared();
    if (instanceIdRef.current === null) {
      shared.seq += 1;
      instanceIdRef.current = `gc-back-band-${shared.seq}`;
    }
    const myId = instanceIdRef.current;
    let stealTimer: number | null = null;

    const arbitrate = (allowSteal = false) => {
      if (shared.ownerId === myId) {
        setIsOwner(true);
        return;
      }
      const ownerEl =
        shared.ownerId !== null
          ? document.querySelector(
              `[${BACK_BAND_OWNER_ATTR}="${shared.ownerId}"]`,
            )
          : null;
      if (ownerEl !== null) {
        /** Dueña viva localizada en el DOM: esta copia sobra. */
        setIsOwner(false);
        return;
      }
      if (shared.ownerId !== null) {
        /**
         * Dueña registrada sin elemento localizable: o acaba de
         * reclamar y su elemento entra en el commit siguiente, o murió
         * sin liberar. Robar en el primer caso duplicaría la banda, así
         * que el relevo espera una gracia breve y solo roba si el
         * elemento sigue sin aparecer.
         */
        if (!allowSteal) {
          if (stealTimer === null) {
            stealTimer = window.setTimeout(() => {
              stealTimer = null;
              arbitrate(true);
            }, 80);
          }
          setIsOwner(false);
          return;
        }
        shared.ownerId = null;
      }
      const foreignBand = Array.from(
        document.querySelectorAll(BACK_BAND_SELECTOR),
      ).some((el) => el !== bandRef.current);
      if (foreignBand) {
        /** Banda huérfana de otro árbol: manda la que ya está en el DOM. */
        setIsOwner(false);
        return;
      }
      shared.ownerId = myId;
      if (bandRef.current !== null) {
        bandRef.current.setAttribute(BACK_BAND_OWNER_ATTR, myId);
      }
      setIsOwner(true);
    };

    const onDomMutation = () => arbitrate();
    const onReleased = () => arbitrate();
    arbitrate();
    const observer = new MutationObserver(onDomMutation);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener(BACK_BAND_RELEASED_EVENT, onReleased);
    return () => {
      if (stealTimer !== null) window.clearTimeout(stealTimer);
      observer.disconnect();
      window.removeEventListener(BACK_BAND_RELEASED_EVENT, onReleased);
      if (shared.ownerId === myId) {
        shared.ownerId = null;
        window.dispatchEvent(new Event(BACK_BAND_RELEASED_EVENT));
      }
    };
  }, [show]);

  /** Sella el atributo de dueña en mi elemento cada vez que se pinta. */
  useIsomorphicLayoutEffect(() => {
    const el = bandRef.current;
    const myId = instanceIdRef.current;
    if (el !== null && myId !== null && getBackBandShared().ownerId === myId) {
      el.setAttribute(BACK_BAND_OWNER_ATTR, myId);
    }
  });

  if (!show || !isOwner) return null;

  /**
   * Sin historial interno, el respaldo es el padre lógico de la vista
   * (regla de Jose, 2026-12-05), no la página principal a secas: antes
   * este respaldo era «/» para todas las vistas y cualquier fallo del
   * rastro se convertía en un salto a home.
   */
  const fallbackHref = storefrontLogicalParentHref(pathname);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }

    event.preventDefault();

    /**
     * Un toque, un paso (corrección del 2026-12-19, defecto «el botón
     * de retorno a veces salta 2 pasos»): un duplicado fantasma del
     * mismo gesto sobre esta misma banda se ignora, con el
     * `preventDefault` ya aplicado para que tampoco navegue por su
     * cuenta al respaldo. La guarda va ANTES de delegar en el
     * asistente: un duplicado no puede bajar dos pasos del asistente
     * ni dos pasos de la cadena. Un segundo toque deliberado llega
     * tras la navegación del primero, sobre otra instancia.
     */
    const now = Date.now();
    if (now - lastHandledAtRef.current < 400) return;
    lastHandledAtRef.current = now;

    /**
     * «Arma tu sistema» registra un paso atrás propio mientras está
     * montado más allá de su primer paso (lib/wizard-step-history):
     * el toque baja UN paso dentro del asistente por el historial en
     * vez de salir de su página. Sin asistente montado no hay
     * manejador registrado, este chequeo devuelve `false` y el botón
     * sigue su lógica de siempre, sin cambios en el resto del sitio.
     */
    if (consumeWizardStepBack()) {
      return;
    }

    if (canGoBackInternally()) {
      const currentHref = `${window.location.pathname}${window.location.search}`;
      const backHref = resolveHistoryBackTarget(currentHref);
      if (backHref) {
        recordBackStepArrival(backHref);
        /**
         * Camino real (rondas nocturnas del 2026-12-17): el paso atrás
         * del sitio se añade a la secuencia de pantallas como una
         * entrada NUEVA con el destino, con el rastro lógico ya
         * desapilado hasta él (`commitHistoryBackStep`), para que el
         * atrás del navegador deshaga ESTE paso y vuelva a la pantalla
         * que el usuario acaba de dejar, en vez de seguir retrocediendo
         * por debajo del origen. Con el rastro desfasado (destino no
         * localizado) se conserva el `router.back()` de siempre.
         *
         * La entrada nueva se crea con una navegación de DOCUMENTO, no
         * con `router.push` (reapertura del 2026-12-17): el vuelo del
         * router entre los árboles (pub)/(main) puede ser descartado
         * por el cliente y dejaba el rastro confirmado sin mover la
         * pantalla (primer clic muerto y duplicados al segundo clic;
         * ver la nota gemela en `StorefrontProductBackLink`). La
         * navegación de documento crea exactamente una entrada real y
         * las señales del regreso viven en sessionStorage.
         */
        if (commitHistoryBackStep(backHref)) {
          window.location.assign(backHref);
        } else {
          router.back();
        }
        return;
      }
    }

    /** Sin historial interno (aterrizaje directo o enlace compartido). */
    recordBackStepArrival(fallbackHref);
    router.push(fallbackHref);
    scrollStorefrontToPageTop();
    window.setTimeout(scrollStorefrontToPageTop, 50);
  };

  return (
    <div
      ref={bandRef}
      data-gc-global-back-band=""
      className={cn(
        "gc-m-unstick sticky z-40 h-[var(--site-back-band-height)] border-b border-border/60 bg-card/85 backdrop-blur-md",
        pathname && hasMarketingHeader(pathname)
          ? "top-[var(--site-header-height)]"
          : "top-0",
      )}
    >
      <div className="mx-auto flex h-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
        <Link
          href={fallbackHref}
          onClick={handleClick}
          className="inline-flex cursor-pointer items-center gap-1.5 self-start rounded-full border border-primary bg-primary px-3.5 py-2 text-sm font-semibold leading-none text-primary-foreground shadow-sm no-underline transition-colors hover:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden strokeWidth={2.5} />
          {t("storefront.productDetail.back")}
        </Link>
      </div>
    </div>
  );
}
