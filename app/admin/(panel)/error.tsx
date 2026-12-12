"use client";

import { useEffect } from "react";
import { ConnectionErrorState } from "@/components/errors/ConnectionErrorState";
import { StaleBuildReloadingState } from "@/components/errors/StaleBuildReloadingState";
import { useBoundaryRetry } from "@/components/errors/use-boundary-retry";
import { useStaleBuildRecovery } from "@/components/errors/use-stale-build-recovery";
import { resolveBoundaryError } from "@/lib/errors/resolve-boundary-error";

export default function AdminPanelError({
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
    return <StaleBuildReloadingState />;
  }

  return <ConnectionErrorState isNetworkError={isNetworkError} onRetry={retry} />;
}
