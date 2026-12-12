"use client";

import { useEffect, useState } from "react";
import {
  isStaleBuildError,
  tryStaleBuildRecovery,
} from "@/lib/errors/stale-build-error";

/**
 * Último boundary: captura fallos del propio layout raíz, donde error.tsx
 * no llega. Autónomo a propósito (sin providers ni CSS del sitio, porque el
 * layout es justo lo que falló): si el error es de build viejo, se rescata
 * solo con una recarga; si no, ofrece recargar a mano.
 */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
  unstable_retry?: () => void;
}) {
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    console.error(error);
    if (isStaleBuildError(error) && tryStaleBuildRecovery()) {
      setRecovering(true);
    }
  }, [error]);

  return (
    <html lang="es">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#f4f6f8",
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
          color: "#1a2433",
          padding: "24px",
          boxSizing: "border-box",
        }}
      >
        <div style={{ maxWidth: 480, textAlign: "center" }}>
          {recovering ? (
            <p style={{ fontSize: 16, fontWeight: 600 }}>
              La tienda se acaba de actualizar. Recargando con la versión más
              reciente…
              <br />
              <span style={{ fontWeight: 400, color: "#5b6b7f" }}>
                The store was just updated. Reloading with the latest version…
              </span>
            </p>
          ) : (
            <>
              <h1 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 8px" }}>
                No se pudo cargar esta sección
              </h1>
              <p style={{ fontSize: 14, color: "#5b6b7f", margin: "0 0 4px" }}>
                Ocurrió un problema al procesar la solicitud. Vuelve a
                intentarlo en unos segundos.
              </p>
              <p style={{ fontSize: 14, color: "#5b6b7f", margin: "0 0 24px" }}>
                This section could not be loaded. Please try again in a few
                seconds.
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{
                  height: 44,
                  padding: "0 24px",
                  borderRadius: 999,
                  border: "none",
                  backgroundColor: "#357fd2",
                  color: "#ffffff",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Recargar página / Reload page
              </button>
            </>
          )}
        </div>
      </body>
    </html>
  );
}
