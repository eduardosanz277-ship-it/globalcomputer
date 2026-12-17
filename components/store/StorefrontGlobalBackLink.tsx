"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { recordBackStepArrival } from "@/lib/history-trail";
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
import { useEffect, useRef, useState, type MouseEvent } from "react";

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
function shouldShowGlobalBackLink(pathname: string | null): boolean {
  if (!pathname) return false;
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
 * Registro en cliente de las instancias montadas de esta banda, en orden
 * de montaje. La banda se monta en el layout raíz de DOS árboles
 * ((main) y (pub)); en una carga directa solo vive un árbol, pero al
 * navegar en cliente cruzando de un árbol al otro ambas instancias
 * pueden coexistir montadas un tiempo, y Jose vio las dos bandas
 * apiladas en su teléfono (2026-12-16). La guarda de unicidad de abajo
 * deja visible SOLO la primera instancia montada: la segunda se oculta
 * mientras la primera viva, y si la primera se desmonta, la siguiente
 * pasa a ser la visible. Nunca puede quedar una página con cero bandas:
 * la primera del registro siempre se pinta.
 */
const mountedBackBandInstances: symbol[] = [];
const backBandListeners = new Set<() => void>();

function notifyBackBandListeners(): void {
  backBandListeners.forEach((listener) => {
    listener();
  });
}

export function StorefrontGlobalBackLink() {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const show = shouldShowGlobalBackLink(pathname);
  const [isDuplicate, setIsDuplicate] = useState(false);
  const instanceIdRef = useRef<symbol | null>(null);
  if (instanceIdRef.current === null) {
    instanceIdRef.current = Symbol("gc-global-back-band");
  }

  /**
   * Guarda de unicidad: esta instancia se registra al montarse y solo se
   * pinta si es la primera del registro. No toca la lógica del botón
   * (historial interno ni ruta de respaldo): solo decide si ESTA copia
   * sobra porque ya hay otra banda viva del otro árbol.
   */
  useEffect(() => {
    if (!show) return;
    const instanceId = instanceIdRef.current as symbol;
    mountedBackBandInstances.push(instanceId);
    const recompute = () => {
      setIsDuplicate(mountedBackBandInstances[0] !== instanceId);
    };
    backBandListeners.add(recompute);
    recompute();
    notifyBackBandListeners();
    return () => {
      const index = mountedBackBandInstances.indexOf(instanceId);
      if (index >= 0) mountedBackBandInstances.splice(index, 1);
      backBandListeners.delete(recompute);
      notifyBackBandListeners();
    };
  }, [show]);

  if (!show || isDuplicate) return null;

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
        router.back();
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
