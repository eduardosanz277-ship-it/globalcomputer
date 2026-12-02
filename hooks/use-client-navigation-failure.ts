"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { appNavigationCancel } from "@/lib/app-loading";

const NAVIGATION_TIMEOUT_MS = 8000;
/** Pausa antes del único reintento automático de navegación. */
const AUTO_RETRY_DELAY_MS = 800;

type Options = {
  /**
   * Ante el primer fallo de una navegación (timeout sin resolver), reintenta
   * UNA vez en silencio con `router.refresh()` antes de mostrar el error.
   * Un parpadeo transitorio del servidor o de la red no debe tumbar la
   * vista entera; si el reintento tampoco resuelve, sale el error como
   * siempre. Si el navegador consta offline, no hay reintento: el fallo es
   * definitivo desde el inicio.
   */
  autoRetryOnce?: boolean;
};

/**
 * Detecta navegaciones cliente (p. ej. cambio de tab) que no resuelven por falta de red.
 * `navigationKey` debe cambiar cuando la navegación termina (pathname, searchParams, tab…).
 */
export function useClientNavigationFailure(
  navigationKey: string,
  options: Options = {},
) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const autoRetryOnce = options.autoRetryOnce ?? false;

  useEffect(() => {
    setLoading(false);
    setFailed(false);
    setAttempt(0);
  }, [navigationKey]);

  useEffect(() => {
    if (!loading) return;

    let retryTimer: number | undefined;
    if (autoRetryOnce && attempt === 1) {
      retryTimer = window.setTimeout(() => {
        router.refresh();
      }, AUTO_RETRY_DELAY_MS);
    }

    const fail = () => {
      if (
        autoRetryOnce &&
        attempt === 0 &&
        typeof navigator !== "undefined" &&
        navigator.onLine
      ) {
        setAttempt(1);
        return;
      }
      setLoading(false);
      setFailed(true);
      appNavigationCancel();
    };

    const timeoutId = window.setTimeout(fail, NAVIGATION_TIMEOUT_MS);
    window.addEventListener("offline", fail);

    return () => {
      window.clearTimeout(timeoutId);
      if (retryTimer) window.clearTimeout(retryTimer);
      window.removeEventListener("offline", fail);
    };
  }, [loading, attempt, autoRetryOnce, router]);

  /** @returns `false` si la navegación no debe iniciarse (offline). */
  const startNavigation = useCallback((): boolean => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setFailed(true);
      appNavigationCancel();
      return false;
    }
    setFailed(false);
    setLoading(true);
    return true;
  }, []);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt(0);
    router.refresh();
  }, [router]);

  return { loading, failed, startNavigation, retry };
}
