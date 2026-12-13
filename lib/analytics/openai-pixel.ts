/**
 * Ayudante de medición del píxel de conversiones de OpenAI Ads.
 *
 * El script base (oaiq) se inyecta en el <head> de ambos layouts raíz con
 * el código exacto que genera la plataforma (píxel
 * KLdaJGrL8niFTkuUj1njuJ). Ese stub encola las llamadas aunque el SDK
 * (https://bzrcdn.openai.com/sdk/oaiq.min.js) aún no haya cargado, así
 * que aquí solo hay que invocar `window.oaiq` si ya existe; si el píxel
 * estuviera bloqueado (adblock, sin red), la medición se omite en
 * silencio y nunca rompe la página.
 */

type OaiqFn = (...args: unknown[]) => void;

declare global {
  interface Window {
    oaiq?: OaiqFn;
  }
}

export function measureOpenAiConversion(...args: unknown[]): void {
  if (typeof window === "undefined") return;
  try {
    if (typeof window.oaiq === "function") {
      window.oaiq(...args);
    }
  } catch {
    // La medición jamás debe interferir con la navegación del cliente.
  }
}

/** Clic en el teléfono (evento personalizado «phoneclick»). */
export function measureOpenAiPhoneClick(): void {
  measureOpenAiConversion(
    "measure",
    "custom",
    { type: "custom" },
    { custom_event_name: "phoneclick" },
  );
}

/** Envío exitoso del formulario de servicios/estimados (lead_created). */
export function measureOpenAiLeadCreated(): void {
  measureOpenAiConversion("measure", "lead_created", {
    type: "customer_action",
  });
}
