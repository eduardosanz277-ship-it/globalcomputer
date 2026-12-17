"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import {
  commitHistoryBackStep,
  recordBackStepArrival,
} from "@/lib/history-trail";
import {
  canGoBackInternally,
  consumeStorefrontProductBackHref,
  isStorefrontListingPath,
  isStorefrontProductDetailPath,
  noteStorefrontProductHistoryBack,
  recordStorefrontProductVisit,
  resetStorefrontProductNavStack,
  scrollStorefrontToPageTop,
  resolveHistoryBackTarget,
  STOREFRONT_CATALOG_PATH,
} from "@/lib/storefront-product-nav";
import { cn } from "@/utils/cn";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type MouseEvent } from "react";

type Props = {
  className?: string;
  /** Origen (`?from=`): listado o ficha anterior. */
  fromPath?: string | null;
  /** Categoría/subcategoría del producto si no hay `from`. */
  taxonomyPath?: string | null;
};

export function StorefrontProductBackLink({
  className,
  fromPath,
  taxonomyPath = null,
}: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const fallbackHref =
    fromPath && isStorefrontListingPath(fromPath)
      ? fromPath
      : fromPath && isStorefrontProductDetailPath(fromPath)
        ? fromPath
        : taxonomyPath && isStorefrontListingPath(taxonomyPath)
          ? taxonomyPath
          : STOREFRONT_CATALOG_PATH;

  useEffect(() => {
    recordStorefrontProductVisit(fromPath);
  }, [fromPath]);

  const goTo = (href: string) => {
    /**
     * Todo regreso de este botón registra su llegada (ver
     * `recordBackStepArrival` en `lib/history-trail`): la restauración
     * del menú «Categorías» al volver a la vista de origen no puede
     * depender solo de la señal «pop» del navegador.
     */
    recordBackStepArrival(href);
    router.push(href);
    scrollStorefrontToPageTop();
    window.setTimeout(scrollStorefrontToPageTop, 50);
  };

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
     * Vuelta por el camino real: el destino es la entrada anterior del
     * rastro (la pantalla de la que se vino, con su query completa:
     * página, filtros y orden del listado) y la restauración de su
     * posición la hace la memoria del propio listado sobre la llegada
     * registrada en el clic. La guarda de `resolveHistoryBackTarget`
     * evita un auto-bucle si la entrada anterior fuera esta misma ficha
     * (p. ej. tras una recarga con el rastro desfasado).
     */
    if (canGoBackInternally()) {
      const currentHref = `${window.location.pathname}${window.location.search}`;
      const backHref = resolveHistoryBackTarget(currentHref);
      if (backHref) {
        noteStorefrontProductHistoryBack();
        recordBackStepArrival(backHref);
        /**
         * Camino real (rondas nocturnas del 2026-12-17): el paso atrás
         * del sitio se añade a la secuencia de pantallas con un `push`
         * al destino, con el rastro lógico ya desapilado hasta él
         * (`commitHistoryBackStep` en `lib/history-trail`), para que el
         * atrás del navegador deshaga ESTE paso y vuelva a esta ficha,
         * en vez de saltar por debajo del listado a lo que hubiera
         * antes (el carrito u otra ficha vieja). Con el rastro
         * desfasado (destino no localizado) se conserva el
         * `router.back()` de siempre.
         */
        if (commitHistoryBackStep(backHref)) {
          router.push(backHref);
        } else {
          router.back();
        }
        return;
      }
    }

    /** Sin historial interno (aterrizaje directo o enlace compartido). */
    if (fromPath && isStorefrontListingPath(fromPath)) {
      resetStorefrontProductNavStack();
      goTo(fromPath);
      return;
    }

    if (fromPath && isStorefrontProductDetailPath(fromPath)) {
      const previousHref = consumeStorefrontProductBackHref();
      goTo(
        previousHref && isStorefrontProductDetailPath(previousHref)
          ? previousHref
          : fromPath,
      );
      return;
    }

    resetStorefrontProductNavStack();
    goTo(fallbackHref);
  };

  return (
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
  );
}
