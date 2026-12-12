"use client";

import { useEffect, useState } from "react";
import {
  isStaleBuildError,
  tryStaleBuildRecovery,
} from "@/lib/errors/stale-build-error";

/**
 * Para los error boundaries: si el error es de build viejo (despliegue nuevo
 * bajo una sesión abierta), la vista se rescata sola con una recarga
 * completa en vez de dejar al cliente clavado en la tarjeta de error.
 * Devuelve `true` mientras la recarga está en curso, para pintar un estado
 * neutro de «actualizando» en lugar de la tarjeta de error.
 */
export function useStaleBuildRecovery(error: unknown): boolean {
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    if (isStaleBuildError(error) && tryStaleBuildRecovery()) {
      setRecovering(true);
    }
  }, [error]);

  return recovering;
}
