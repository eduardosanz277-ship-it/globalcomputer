"use client";

import { useEffect } from "react";
import { ConnectionErrorState } from "@/components/errors/ConnectionErrorState";
import { StaleBuildReloadingState } from "@/components/errors/StaleBuildReloadingState";
import { useBoundaryRetry } from "@/components/errors/use-boundary-retry";
import { useStaleBuildRecovery } from "@/components/errors/use-stale-build-recovery";
import { resolveBoundaryError } from "@/lib/errors/resolve-boundary-error";

/** Errores de páginas públicas (tienda, servicios, contacto, etc.). Admin y profile tienen su propio error.tsx. */
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  /** Despliegue nuevo bajo sesión abierta: rescate solo con una recarga. */
  const recovering = useStaleBuildRecovery(error);
  const { isNetworkError } = resolveBoundaryError(error);
  const retry = useBoundaryRetry(reset);

  if (recovering) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-gradient-to-b from-muted/30 to-background px-4 py-10">
        <StaleBuildReloadingState />
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-gradient-to-b from-muted/30 to-background px-4 py-10">
      <ConnectionErrorState isNetworkError={isNetworkError} onRetry={retry} />
    </div>
  );
}
