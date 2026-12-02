"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { StorefrontProduct } from "@/modules/catalog/storefront-product.shared";
import { isNetworkActionError } from "@/lib/errors/network-action-error";

const FETCH_TIMEOUT_MS = 12_000;
/** Pausa antes del único reintento automático de la carga de productos. */
const RETRY_DELAY_MS = 800;

function createNetworkError(): TypeError {
  return new TypeError("Failed to fetch");
}

function normalizeLoadError(error: unknown, aborted: boolean): unknown {
  if (aborted || isNetworkActionError(error)) return createNetworkError();
  return error ?? createNetworkError();
}

function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine;
}

type Options = {
  /** Si es false, no hidrata (p. ej. drawer cerrado). Al volver a true se reinicia el estado. */
  enabled?: boolean;
};

export function useCartProductsMap(
  productIds: string[],
  options: Options = {},
): {
  productsById: Record<string, StorefrontProduct>;
  loading: boolean;
  /** Error al hidratar productos (p. ej. sin red); no confundir con producto dado de baja. */
  loadError: unknown | null;
  retry: () => void;
} {
  const enabled = options.enabled ?? true;
  const key = useMemo(
    () => [...new Set(productIds)].sort().join(","),
    [productIds],
  );

  const [productsById, setProductsById] = useState<
    Record<string, StorefrontProduct>
  >({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<unknown | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const retry = useCallback(() => {
    setRetryNonce((current) => current + 1);
  }, []);

  /**
   * Antes del paint al abrir el drawer: limpia datos/error obsoletos y comprueba red al instante.
   */
  useLayoutEffect(() => {
    if (!enabled) return;

    if (!key) {
      setProductsById({});
      setLoadError(null);
      setLoading(false);
      return;
    }

    setProductsById({});

    if (isBrowserOffline()) {
      setLoadError(createNetworkError());
      setLoading(false);
      return;
    }

    setLoadError(null);
    setLoading(true);
  }, [enabled, key, retryNonce]);

  useEffect(() => {
    if (!enabled || !key) return;
    if (isBrowserOffline()) return;

    let cancelled = false;
    let offlineFailed = false;
    let currentController: AbortController | null = null;
    let currentTimeoutId: number | undefined;

    const failOffline = () => {
      if (cancelled) return;
      offlineFailed = true;
      currentController?.abort();
      setProductsById({});
      setLoadError(createNetworkError());
      setLoading(false);
    };

    window.addEventListener("offline", failOffline);

    const attempt = async (): Promise<StorefrontProduct[]> => {
      const controller = new AbortController();
      currentController = controller;
      let timedOut = false;
      currentTimeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, FETCH_TIMEOUT_MS);

      try {
        const response = await fetch(
          `/api/carrito/productos?ids=${encodeURIComponent(key)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );
        const payload = (await response.json().catch(() => null)) as {
          products?: StorefrontProduct[];
          error?: string;
          code?: string;
        } | null;

        if (!response.ok) {
          if (response.status === 503 || payload?.code === "NETWORK") {
            throw createNetworkError();
          }
          const httpError = new Error(
            typeof payload?.error === "string"
              ? payload.error
              : `HTTP ${response.status}`,
          ) as Error & { status?: number };
          httpError.status = response.status;
          throw httpError;
        }

        return payload?.products ?? [];
      } catch (error) {
        throw normalizeLoadError(error, timedOut);
      } finally {
        if (currentTimeoutId) window.clearTimeout(currentTimeoutId);
      }
    };

    /**
     * Mismo criterio que en la búsqueda: un fallo transitorio (red o 5xx)
     * se reintenta UNA vez en silencio antes de mostrar el error de carga;
     * el evento `offline` explícito no se reintenta porque ya es definitivo.
     */
    const isRetryable = (error: unknown): boolean => {
      if (isNetworkActionError(error)) return true;
      const status = (error as { status?: number } | null)?.status;
      return typeof status === "number" && status >= 500;
    };

    const load = async () => {
      try {
        let list: StorefrontProduct[];
        try {
          list = await attempt();
        } catch (firstError) {
          if (cancelled || offlineFailed || !isRetryable(firstError)) {
            throw firstError;
          }
          await new Promise((resolve) =>
            window.setTimeout(resolve, RETRY_DELAY_MS),
          );
          if (cancelled || offlineFailed) return;
          list = await attempt();
        }
        if (cancelled) return;
        const next: Record<string, StorefrontProduct> = {};
        for (const product of list) {
          next[product.id] = product;
        }
        setProductsById(next);
        setLoadError(null);
      } catch (error) {
        if (cancelled || offlineFailed) return;
        setProductsById({});
        setLoadError(error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      currentController?.abort();
      if (currentTimeoutId) window.clearTimeout(currentTimeoutId);
      window.removeEventListener("offline", failOffline);
    };
  }, [enabled, key, retryNonce]);

  return { productsById, loading, loadError, retry };
}
