"use client";

import { useEffect } from "react";
import { ConnectionErrorState } from "@/components/errors/ConnectionErrorState";
import { StaleBuildReloadingState } from "@/components/errors/StaleBuildReloadingState";
import { useBoundaryRetry } from "@/components/errors/use-boundary-retry";
import { useStaleBuildRecovery } from "@/components/errors/use-stale-build-recovery";
import { resolveBoundaryError } from "@/lib/errors/resolve-boundary-error";

/** Cubre también los fallos del layout de `(panel)`, que su propio error.tsx no captura. */
export default function AdminError({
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
      <main className="flex min-h-[70vh] items-center justify-center bg-gradient-to-b from-muted/30 to-background">
        <StaleBuildReloadingState />
      </main>
    );
  }

  return (
    <main className="flex min-h-[70vh] items-center justify-center bg-gradient-to-b from-muted/30 to-background">
      <ConnectionErrorState isNetworkError={isNetworkError} onRetry={retry} />
    </main>
  );
}
