import "server-only";

/**
 * ÚNICO punto de llamada al modelo de lenguaje del chatbot de la tienda.
 * Todo el resto del sistema (widget, endpoint, búsqueda de catálogo,
 * políticas, traspaso a WhatsApp y registro) funciona sin esta pieza.
 *
 * Proveedor según las variables de entorno del servidor:
 * - OPENAI_API_KEY  -> OpenAI Chat Completions (modelo: CHAT_MODEL o gpt-4o-mini)
 * - ANTHROPIC_API_KEY -> Anthropic Messages (modelo: CHAT_MODEL o claude-haiku-4-5)
 *
 * Si no hay ninguna clave, `isChatLlmConfigured()` devuelve false y
 * `generateChatReply()` devuelve null: el servicio responde entonces con
 * el mensaje de respaldo amable y ofrece WhatsApp. Ninguna otra parte del
 * código debe llamar a un proveedor LLM directamente.
 */

export type ChatLlmMessage = {
  role: "user" | "assistant";
  content: string;
};

const LLM_TIMEOUT_MS = 20_000;
const MAX_OUTPUT_TOKENS = 700;

export function isChatLlmConfigured(): boolean {
  return Boolean(
    process.env.OPENAI_API_KEY?.trim() ||
      process.env.ANTHROPIC_API_KEY?.trim(),
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = LLM_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function callOpenAi(
  apiKey: string,
  systemPrompt: string,
  messages: ChatLlmMessage[],
  timeoutMs?: number,
): Promise<string | null> {
  const model = process.env.CHAT_MODEL?.trim() || "gpt-4o-mini";
  const res = await fetchWithTimeout("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      max_tokens: MAX_OUTPUT_TOKENS,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
  }, timeoutMs);
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error(`[chat] OpenAI rechazó la llamada (${res.status}): ${detail.slice(0, 300)}`);
    return null;
  }
  const json = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
  } | null;
  const text = json?.choices?.[0]?.message?.content?.trim();
  return text ? text : null;
}

async function callAnthropic(
  apiKey: string,
  systemPrompt: string,
  messages: ChatLlmMessage[],
  timeoutMs?: number,
): Promise<string | null> {
  const model = process.env.CHAT_MODEL?.trim() || "claude-haiku-4-5";
  const res = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      temperature: 0.3,
      system: systemPrompt,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    }),
  }, timeoutMs);
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error(`[chat] Anthropic rechazó la llamada (${res.status}): ${detail.slice(0, 300)}`);
    return null;
  }
  const json = (await res.json().catch(() => null)) as {
    content?: Array<{ type?: string; text?: string }>;
  } | null;
  const text = json?.content
    ?.filter((block) => block.type === "text")
    .map((block) => block.text ?? "")
    .join("")
    .trim();
  return text ? text : null;
}

/**
 * Genera la respuesta del asistente. Devuelve null si no hay proveedor
 * configurado o si la llamada falla; el llamador usa el respaldo amable.
 */
export async function generateChatReply(input: {
  systemPrompt: string;
  messages: ChatLlmMessage[];
  /**
   * Tope de espera propio de la llamada (entrenamiento/latencia
   * 2026-12-15): la interpretación semántica usa un tope más corto
   * que la respuesta final — si el proveedor se cuelga, la vía
   * determinista responde sin esperar 20 s a un intérprete que no
   * llega. Sin valor, el tope general de siempre.
   */
  timeoutMs?: number;
}): Promise<string | null> {
  const openAiKey = process.env.OPENAI_API_KEY?.trim();
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  try {
    if (openAiKey) {
      return await callOpenAi(openAiKey, input.systemPrompt, input.messages, input.timeoutMs);
    }
    if (anthropicKey) {
      return await callAnthropic(anthropicKey, input.systemPrompt, input.messages, input.timeoutMs);
    }
    return null;
  } catch (error) {
    console.error("[chat] error llamando al proveedor LLM:", error);
    return null;
  }
}
