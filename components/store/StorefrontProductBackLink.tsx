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
import { useEffect, useRef, type MouseEvent } from "react";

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

  const lastHandledAtRef = useRef(0);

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
     * Un toque, un paso (corrección del 2026-12-19, defecto «el botón
     * de retorno a veces salta 2 pasos»): un duplicado fantasma del
     * mismo gesto sobre esta misma banda se ignora, con el
     * `preventDefault` ya aplicado para que tampoco navegue por su
     * cuenta al respaldo. Un segundo toque deliberado llega tras la
     * navegación del primero, sobre otra instancia, y da el
     * siguiente paso de la cadena.
     */
    const now = Date.now();
    if (now - lastHandledAtRef.current < 400) return;
    lastHandledAtRef.current = now;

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
         * del sitio se añade a la secuencia de pantallas como una
         * entrada NUEVA con el destino, con el rastro lógico ya
         * desapilado hasta él (`commitHistoryBackStep` en
         * `lib/history-trail`), para que el atrás del navegador deshaga
         * ESTE paso y vuelva a esta ficha, en vez de saltar por debajo
         * del listado a lo que hubiera antes (el carrito u otra ficha
         * vieja). Con el rastro desfasado (destino no localizado) se
         * conserva el `router.back()` de siempre.
         *
         * La entrada nueva se crea con una navegación de DOCUMENTO, no
         * con `router.push` (reapertura del 2026-12-17, verificada en
         * sesión viva): el vuelo del router entre los dos árboles
         * (pub)/(main) puede ser descartado por el cliente (el servidor
         * responde 500 a la petición de vuelo hacia URLs que el proxy
         * deja en el otro árbol, el mismo fenómeno documentado en
         * `StorefrontProductCatalog`), y un push descartado dejaba el
         * rastro ya confirmado pero la pantalla sin moverse: el primer
         * clic moría y el segundo empujaba OTRA entrada del listado,
         * que era el duplicado que el atrás del navegador recorría
         * después. Una navegación de documento no se descarta: crea
         * exactamente una entrada real, y todas las señales del regreso
         * (rastro, llegada registrada, memoria de posición del listado)
         * viven en sessionStorage y sobreviven a la carga.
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
