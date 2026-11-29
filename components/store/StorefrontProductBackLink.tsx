"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { recordBackStepArrival } from "@/lib/history-trail";
import {
  canGoBackInternally,
  consumeStorefrontProductBackHref,
  isStorefrontListingPath,
  isStorefrontProductDetailPath,
  noteStorefrontProductHistoryBack,
  recordStorefrontProductVisit,
  resetStorefrontProductNavStack,
  scrollStorefrontToPageTop,
  storefrontHistoryBackHref,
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
     * Vuelta natural con el historial del navegador: el listado conserva su
     * estado en la URL (página, filtros, orden) y Next.js restaura la
     * posición de scroll al regresar. Antes se hacía `push` al `?from=`
     * (solo pathname, sin query) forzando el scroll arriba: el usuario
     * volvía siempre al inicio del listado, en la primera página.
     * La guarda evita un auto-bucle si la entrada anterior fuera esta
     * misma ficha (p. ej. tras una recarga con el rastro desfasado).
     */
    if (canGoBackInternally()) {
      const backHref = storefrontHistoryBackHref();
      const currentHref = `${window.location.pathname}${window.location.search}`;
      if (backHref !== currentHref) {
        noteStorefrontProductHistoryBack();
        if (backHref) recordBackStepArrival(backHref);
        router.back();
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
