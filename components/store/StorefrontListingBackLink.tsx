"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import {
  commitHistoryBackStep,
  recordBackStepArrival,
} from "@/lib/history-trail";
import {
  canGoBackInternally,
  scrollStorefrontToPageTop,
  resolveHistoryBackTarget,
} from "@/lib/storefront-product-nav";
import { cn } from "@/utils/cn";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, type MouseEvent } from "react";

type Props = {
  /**
   * Destino cuando no hay historial interno (aterrizaje directo o enlace
   * compartido): la vista general de la marca en las categorías por tipo,
   * la página principal en la vista de marca, el catálogo y la búsqueda.
   */
  fallbackHref: string;
  className?: string;
};

/**
 * Banda «Volver» de las páginas de listado (categoría por marca y tipo,
 * vista general de marca, catálogo y resultados de búsqueda): la misma
 * pastilla azul de la ficha de producto, en la misma banda fija bajo el
 * header, visible sin hacer scroll.
 *
 * El regreso usa el historial real de la pestaña (mismo mecanismo que el
 * botón de la ficha, `lib/history-trail` vía `lib/storefront-product-nav`):
 * si la entrada anterior es del propio sitio, `router.back()` vuelve a
 * ella conservando su estado en la URL (página, filtros, orden) y la
 * posición de scroll que restaura el navegador. Sin historial interno se
 * navega al respaldo de la plantilla.
 */
export function StorefrontListingBackLink({ fallbackHref, className }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const lastHandledAtRef = useRef(0);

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
     * de retorno a veces salta 2 pasos»): si el mismo gesto vuelve a
     * disparar el clic sobre esta misma banda (duplicado fantasma que
     * iOS puede sintetizar al navegar), se ignora; el
     * `preventDefault` de arriba ya impidió que el duplicado navegara
     * por su cuenta al destino de respaldo del enlace. La ventana es
     * corta a propósito: un segundo toque deliberado llega tras la
     * navegación que el primero disparó, ya sobre otra instancia de
     * la banda, y ejecuta el siguiente paso de la cadena.
     */
    const now = Date.now();
    if (now - lastHandledAtRef.current < 400) return;
    lastHandledAtRef.current = now;

    if (canGoBackInternally()) {
      const currentHref = `${window.location.pathname}${window.location.search}`;
      const backHref = resolveHistoryBackTarget(currentHref);
      if (backHref) {
        /**
         * La llegada a ese destino queda registrada por el propio botón
         * (no solo por el `popstate`): la restauración del menú
         * «Categorías» al volver fallaba en esta ruta dependiendo solo
         * de la señal «pop» (ver `recordBackStepArrival` en
         * `lib/history-trail`).
         *
         * Camino real (rondas nocturnas del 2026-12-17): el paso atrás
         * del sitio se añade a la secuencia de pantallas como una
         * entrada NUEVA con el destino, con el rastro lógico ya
         * desapilado hasta él (`commitHistoryBackStep`), para que el
         * atrás del navegador deshaga ESTE paso en vez de seguir
         * retrocediendo por debajo del origen. Con el rastro desfasado
         * se conserva el `router.back()` de siempre.
         *
         * La entrada nueva se crea con una navegación de DOCUMENTO, no
         * con `router.push` (reapertura del 2026-12-17): el vuelo del
         * router entre los árboles (pub)/(main) puede ser descartado
         * por el cliente y dejaba el rastro confirmado sin mover la
         * pantalla (primer clic muerto y entrada duplicada del listado
         * al segundo clic; ver la nota gemela en
         * `StorefrontProductBackLink`). La navegación de documento crea
         * exactamente una entrada real y las señales del regreso viven
         * en sessionStorage.
         */
        recordBackStepArrival(backHref);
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
    <div className="gc-m-unstick sticky top-[var(--site-header-height)] z-40 h-[var(--site-back-band-height)] border-b border-border/60 bg-card/85 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
        <Link
          href={fallbackHref}
          onClick={handleClick}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 self-start rounded-full border border-primary bg-primary px-3.5 py-2 text-sm font-semibold leading-none text-primary-foreground shadow-sm no-underline transition-colors hover:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2",
            className,
          )}
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden strokeWidth={2.5} />
          {t("storefront.productDetail.back")}
        </Link>
      </div>
    </div>
  );
}
