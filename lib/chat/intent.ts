import "server-only";

import type { Locale } from "@/components/i18n/translations";
import { generateChatReply, isChatLlmConfigured } from "@/lib/chat/llm";

/**
 * Interpretación semántica de la intención del cliente.
 *
 * POR QUÉ EXISTE (mandato de Jose, 2026-12-06): la capa de reglas por
 * palabras clave cae en un hueco distinto por cada tipo de producto
 * que el cliente nombra en lenguaje llano («un contacto», «y de humo»,
 * «el que detecta cuando abren la puerta»): cada hueco pedía otro
 * parche de sinónimos y el chat seguía negando productos reales. La
 * solución definitiva no es alimentar más listas, es interpretar el
 * SIGNIFICADO de lo pedido y resolverlo contra el registro completo
 * del catálogo. Eso hace esta pieza: el modelo traduce lo que el
 * cliente quiere decir —con sus errores de dictado, sus fragmentos
 * que continúan la conversación y su lenguaje del oficio— a conceptos
 * de búsqueda tal como el catálogo nombra las cosas (nombre funcional
 * en español e inglés y, cuando la marca es conocida, su línea
 * comercial). La recuperación y la validación siguen siendo
 * deterministas y verificables contra la base de datos: esta capa
 * propone conceptos, jamás productos ni existencias.
 */

export type ChatIntent = {
  /** Frases cortas de búsqueda (ES y EN) contra el registro completo. */
  concepts: string[];
  /** Qué producto pide el cliente, en una frase corta. */
  productType: string | null;
};

const INTENT_SYSTEM_PROMPT = [
  "Eres el intérprete de consultas de una tienda de seguridad electrónica (alarmas, cámaras, control de acceso, portones).",
  "El cliente escribe como habla: frases cortas, errores de dictado, fragmentos que continúan la conversación anterior.",
  "Tu único trabajo es decir QUÉ PRODUCTO está pidiendo, en el lenguaje en que un catálogo lo nombraría.",
  "",
  "Devuelve SOLO un objeto JSON con esta forma exacta, sin texto adicional:",
  '{"concepts": ["..."], "productType": "..."}',
  "",
  "concepts: de 4 a 8 frases cortas de búsqueda (1 a 4 palabras cada una) que juntas describan el producto pedido TAL COMO APARECERÍA EN UN CATÁLOGO:",
  "- el nombre funcional en español (detector de humo, contacto magnético, sensor de apertura, detector pir, sirena exterior)",
  "- el nombre funcional en inglés SIEMPRE, aunque el cliente escriba en español: buena parte del catálogo nombra los productos en inglés (smoke detector, door contact, pir detector, water leak sensor, glass break)",
  "- sustantivos clave sueltos en AMBOS idiomas cuando ayuden (humo y smoke, movimiento y motion, inundación y leak, cristal y glass)",
  "- si el cliente da una marca conocida y esa marca vende el producto con un nombre comercial propio, incluye también esa línea comercial. Ejemplos del oficio: en Ajax, contacto de puerta = DoorProtect, movimiento = MotionProtect, humo/incendio = FireProtect, inundación = LeaksProtect, rotura de cristal = GlassProtect, sirena = HomeSiren o StreetSiren, botón de pánico = Button o DoubleButton, teclado = KeyPad, panel = Hub, repetidor de señal = ReX, control remoto = SpaceControl; en Hikvision los sensores de alarma son la línea AX PRO (DS-PD) y el detector de movimiento se llama Detector PIR.",
  "- los conceptos son frases nominales de catálogo, NUNCA fragmentos de la frase del cliente («con camara», «frente de casa», «pa conectar» no son conceptos) y nunca llevan el nombre de la marca dentro («repetidor», no «repetidor ajax»).",
  "- las preguntas de disponibilidad («¿venden X?», «¿tienen X?», «¿hay X?», «¿consiguen X?») SON búsquedas de producto: interpreta X como el producto pedido.",
  "- genera el conjunto funcional COMPLETO de la función pedida, no te quedes con la primera forma: para movimiento incluye siempre pir y detector pir además de sensor/detector de movimiento y motion; para humo incluye smoke y detector de humo; para inundación incluye leak, fuga de agua, sensor de inundación y water leak; para temperatura o calor incluye heat y temperature (en Ajax el calor lo mide FireProtect Heat); para cristal incluye glass y glass break.",
  "- aunque el cliente no dé marca, incluye igual los nombres comerciales más conocidos del oficio para ese dispositivo (DoorProtect, MotionProtect, FireProtect, LeaksProtect, GlassProtect): son vocabulario del catálogo y ayudan a encontrar el producto cuando el cliente solo describe la función.",
  "",
  "productType: una frase corta que diga qué producto es (ejemplo: «detector de humo para alarma Ajax»).",
  "",
  "Usa el historial de la conversación para resolver fragmentos: si antes se habló de contactos de alarma Ajax y el cliente dice «y de humo», está pidiendo detectores de humo de alarma Ajax.",
  "Si el mensaje actual nombra una función DISTINTA a la de los turnos anteriores (monóxido después de humo, movimiento después de contacto), los conceptos son SOLO de la función nueva: no repitas los conceptos de turnos anteriores.",
  "Interpreta también descripciones sin nombre técnico: «el que detecta cuando abren la puerta» es un contacto magnético / sensor de apertura.",
  "Si el mensaje NO es la búsqueda de un producto (saludo, horarios, envíos, pagos, garantías, instalación, hablar con un humano, texto sin sentido), devuelve {\"concepts\": [], \"productType\": null}.",
  "No inventes marcas que el cliente no haya mencionado ni que no vengan del historial inmediato.",
].join("\n");

function parseIntentJson(text: string): ChatIntent | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      concepts?: unknown;
      productType?: unknown;
    };
    const concepts = Array.isArray(parsed.concepts)
      ? parsed.concepts
          .filter((c): c is string => typeof c === "string")
          .map((c) => c.trim().slice(0, 60))
          .filter((c) => c.length >= 2)
          .slice(0, 8)
      : [];
    const productType =
      typeof parsed.productType === "string" && parsed.productType.trim()
        ? parsed.productType.trim().slice(0, 120)
        : null;
    return { concepts, productType };
  } catch {
    return null;
  }
}

/**
 * Interpreta el mensaje del cliente (con su historial reciente) a
 * conceptos de catálogo. Devuelve null si no hay modelo configurado o
 * la interpretación falla: el llamador sigue con la vía determinista
 * de siempre, sin regresión.
 */
export async function interpretChatIntent(input: {
  message: string;
  historyUserTexts: string[];
  locale: Locale;
}): Promise<ChatIntent | null> {
  if (!isChatLlmConfigured()) return null;
  const history = input.historyUserTexts
    .slice(-3)
    .map((t) => t.slice(0, 300))
    .filter(Boolean);
  const userText = [
    ...(history.length
      ? [
          `Mensajes anteriores del cliente en esta conversación:\n${history
            .map((t) => `- ${t}`)
            .join("\n")}`,
        ]
      : []),
    `Mensaje actual del cliente: ${input.message.slice(0, 500)}`,
  ].join("\n\n");
  try {
    // Doble interpretación con unión de conceptos: una sola pasada del
    // modelo varía entre llamadas (una vez emite la familia completa
    // de sinónimos del oficio y otra se queda con la primera forma), y
    // esa varianza decidía si un producto real se encontraba o se
    // negaba. Dos pasadas independientes y la UNIÓN de sus conceptos
    // hacen la cobertura estable sin listas alimentadas a mano: esta
    // capa propone vocabulario; la validación contra el catálogo
    // sigue siendo determinista y es la que decide.
    const call = () =>
      generateChatReply({
        systemPrompt: INTENT_SYSTEM_PROMPT,
        messages: [{ role: "user", content: userText }],
      }).catch(() => null);
    const [rawA, rawB] = await Promise.all([call(), call()]);
    let parsed = [rawA, rawB]
      .map((raw) => (raw ? parseIntentJson(raw) : null))
      .filter((p): p is ChatIntent => p !== null);
    // Si ambas pasadas volvieron sin conceptos (un fallo de red o
    // una clasificación errónea deja la consulta sin interpretación
    // y el chat negaba productos reales), una tercera pasada decide.
    if (parsed.every((p) => p.concepts.length === 0)) {
      const rawC = await call();
      const third = rawC ? parseIntentJson(rawC) : null;
      if (third && third.concepts.length > 0) parsed = [third];
    }
    if (parsed.length === 0) return null;
    const seen = new Set<string>();
    const concepts: string[] = [];
    for (const intent of parsed) {
      for (const concept of intent.concepts) {
        const key = concept.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        concepts.push(concept);
        if (concepts.length >= 10) break;
      }
      if (concepts.length >= 10) break;
    }
    return {
      concepts,
      productType:
        parsed.find((p) => p.productType)?.productType ?? null,
    };
  } catch (error) {
    console.error("[chat] fallo interpretando la intención:", error);
    return null;
  }
}
