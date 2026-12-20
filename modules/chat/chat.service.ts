import "server-only";

import type { Locale } from "@/components/i18n/translations";
import { translate } from "@/lib/i18n/get-translation";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { splitFullName, upsertGhlContact } from "@/lib/ghl";
import {
  buildChatCatalogContext,
  kitDiskLabel,
  type ChatProductCard,
} from "@/lib/chat/catalog-context";
import {
  buildChatWhatsappUrl,
  getChatSystemPrompt,
} from "@/lib/chat/knowledge";
import {
  generateChatReply,
  isChatLlmConfigured,
  type ChatLlmMessage,
} from "@/lib/chat/llm";
import { checkRateLimit, getClientIp } from "@/lib/chat/rate-limit";

/**
 * Orquestación del chatbot de la tienda: límites, registro de la
 * conversación, contexto real del catálogo, llamada al modelo (aislada en
 * lib/chat/llm.ts), captura de leads al CRM y traspaso a WhatsApp.
 * Ningún fallo auxiliar (registro, CRM) rompe la respuesta al cliente.
 */

export type ChatHistoryItem = {
  role: "user" | "assistant";
  content: string;
  /** SKU mostrados con ese turno del asistente, en orden de pantalla. */
  shownSkus?: string[];
};

export type ChatServiceInput = {
  sessionId: string;
  locale: Locale;
  message: string;
  history: ChatHistoryItem[];
};

export type ChatServiceResult = {
  reply: string;
  products: ChatProductCard[];
  whatsappUrl: string;
  handoff: boolean;
  llmConfigured: boolean;
};

export class ChatRateLimitError extends Error {
  readonly code = "RATE_LIMIT" as const;
  constructor() {
    super("RATE_LIMIT");
    this.name = "ChatRateLimitError";
  }
}

/**
 * Ventana de historial que ve el modelo: una conversación larga de
 * verdad (15 turnos = 30 mensajes) entra ENTERA. Antes eran 12
 * mensajes y todo lo dicho al principio desaparecía del contexto:
 * el chat perdía la cantidad, la marca y lo ya recomendado a mitad
 * de la secuencia (queja de Jose, 2026-12-12).
 */
const MAX_HISTORY_FOR_MODEL = 30;
const MAX_MESSAGE_CHARS = 1000;

const HANDOFF_KEYWORDS = [
  "humano", "persona", "asesor", "agente", "whatsapp", "negociar",
  "negociacion", "descuento especial", "precio especial", "estimado",
  "cotizacion de instalacion", "instalacion", "instalar", "human",
  "agent", "negotiate", "installation", "install", "quote for install",
  "talk to someone", "real person",
];

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function detectHandoff(message: string): boolean {
  const text = normalizeText(message);
  return HANDOFF_KEYWORDS.some((keyword) => text.includes(keyword));
}

/**
 * SANEADOR DE ETIQUETAS DE PRECIO (defecto cazado por Jose en
 * vivo, 2026-12-16): frente al cliente el precio es solo
 * «precio»/«price», jamás «precio público», «precio de compañía»,
 * «public price» ni «business price» — son términos internos del
 * sistema de dos precios. La raíz ya se corrigió en el prompt y
 * en el contexto; esto es la red de seguridad sobre el texto
 * final, por si el modelo reproduce la etiqueta desde cualquier
 * resto de contexto. Conserva la mayúscula inicial si la frase
 * la llevaba.
 */
function sanitizePriceLabels(reply: string): string {
  const fix = (replacement: string) => (match: string) =>
    /^[A-ZÁÉÍÓÚÑ]/.test(match)
      ? replacement.charAt(0).toUpperCase() + replacement.slice(1)
      : replacement;
  return reply
    .replace(
      /\bprecio\s+(?:público|publico|de\s+compañía|de\s+compania|compañía|compania)\b/gi,
      fix("precio"),
    )
    .replace(/\b(?:public|business|company)\s+price\b/gi, fix("price"));
}

/**
 * PUERTA SOCIAL (defecto cazado por Jose en vivo, 2026-12-16):
 * un mensaje que es SOLO saludo o fórmula social («buenas
 * tardes», «hola», «gracias», «ok», «adiós») recibía el contexto
 * de catálogo entero y podía salir con un kit pegado sin que el
 * cliente pidiera nada. La puerta es estricta: mensaje corto en
 * el que TODAS las palabras son vocabulario social y no hay ni
 * una palabra de producto, servicio o gestión. Esos turnos se
 * responden sin catálogo, sin modelo y con CERO tarjetas.
 */
const SOCIAL_TOKENS = new Set([
  "hola", "buenas", "buenos", "buen", "dias", "dia", "tardes",
  "noches", "saludos", "que", "tal", "como", "estas", "esta",
  "bien", "hello", "hi", "hey", "good", "morning", "afternoon",
  "evening", "gracias", "muchas", "mil", "te", "lo", "agradezco",
  "thank", "thanks", "you", "a", "lot", "adios", "hasta",
  "luego", "pronto", "nos", "vemos", "chao", "bye", "goodbye",
  "ok", "okay", "vale", "perfecto", "entendido", "dale", "de",
  "acuerdo", "nada", "hay", "problema", "por", "favor",
]);

type SocialKind = "greeting" | "thanks" | "farewell" | "ack";

function detectSocialMessage(message: string): SocialKind | null {
  const tokens = normalizeText(message)
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0 || tokens.length > 6) return null;
  if (!tokens.every((tok) => SOCIAL_TOKENS.has(tok))) return null;
  if (tokens.some((tok) => tok === "gracias" || tok === "thanks" || tok === "thank")) {
    return "thanks";
  }
  if (
    tokens.some((tok) =>
      ["adios", "bye", "goodbye", "chao", "hasta"].includes(tok),
    )
  ) {
    return "farewell";
  }
  if (
    tokens.some((tok) =>
      ["hola", "buenas", "buenos", "hello", "hi", "hey", "good", "saludos"].includes(tok),
    )
  ) {
    return "greeting";
  }
  return "ack";
}

function socialReply(
  kind: SocialKind,
  message: string,
  locale: Locale,
): string {
  const tokens = normalizeText(message)
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const en = locale === "en";
  if (kind === "thanks") {
    return en
      ? "You're welcome! If you need anything else, I'm here."
      : "¡De nada! Si necesitas algo más, aquí estoy.";
  }
  if (kind === "farewell") {
    return en
      ? "Goodbye! Thanks for reaching out."
      : "¡Hasta luego! Gracias por escribirnos.";
  }
  if (kind === "ack") {
    return en
      ? "Got it. What else can I help you with?"
      : "Perfecto. ¿En qué más puedo ayudarte?";
  }
  // Saludo: se devuelve el saludo en la misma franja que usó el
  // cliente (tardes/noches/días) y se pregunta en qué ayudar.
  if (tokens.includes("tardes") || tokens.includes("afternoon")) {
    return en
      ? "Good afternoon! How can I help you?"
      : "¡Buenas tardes! ¿En qué puedo ayudarte?";
  }
  if (tokens.includes("noches") || tokens.includes("evening")) {
    return en
      ? "Good evening! How can I help you?"
      : "¡Buenas noches! ¿En qué puedo ayudarte?";
  }
  if (tokens.includes("dias") || tokens.includes("morning")) {
    return en
      ? "Good morning! How can I help you?"
      : "¡Buenos días! ¿En qué puedo ayudarte?";
  }
  return en ? "Hello! How can I help you?" : "¡Hola! ¿En qué puedo ayudarte?";
}

const NO_RESULTS_RE =
  /no tengo informacion|no hay informacion|no se encontr|no encontre ningun|no contamos con|no tenemos (ese|esa|esos|esas|ningun)|no hay (ningun|ninguna) (producto|camara|modelo)|no tengo[^.]{0,90}catalogo|no tenemos[^.]{0,90}catalogo|no hay[^.]{0,90}en el catalogo|no veo[^.]{0,60}(en el catalogo|ese producto|esa camara|ese modelo)|don['’]?t have information|no information about|don['’]?t have[^.]{0,80}catalog|we don['’]?t (have|carry)[^.]{0,80}catalog|couldn['’]?t find|could not find|no results found|not (available|found) in (the|our) catalog/;
const CONTRAST_RE = /\bpero\b|sin embargo|alternativ|\bbut\b|however|aunque/;
/**
 * Afirmación de disponibilidad en la misma respuesta: quien niega
 * lo pedido ANTES pero afirma tener lo pedido AHORA («No tengo
 * información sobre las análogas. Puedo ofrecerte cámaras IP de
 * 5 MP…») está PRESENTANDO el resultado, no negándolo: la negación
 * seca es solo la que no afirma ningún producto. Las fórmulas de
 * cortesía hacia WhatsApp («te recomiendo pasar a WhatsApp», «te
 * ofrezco pasar a WhatsApp») NO son afirmación de producto.
 */
const AFFIRM_RE =
  /puedo ofrecerte|te puedo ofrecer|te ofrezco (camaras|modelos|opciones|estas|estos|las|los|una|un)|si tenemos|tenemos (camaras|modelos|opciones|disponibles?)|aqui tienes|te recomiendo (las|los|estas|estos|una|un|camaras|modelos|opciones|el|la)|we (do )?have|i can offer you/;

/**
 * Coherencia texto-tarjetas: si la respuesta del modelo niega tener
 * resultados («No tengo información sobre…»), no puede llevar tarjetas
 * pegadas debajo. Una negación con contraste («no hay uno que cumpla
 * todo, pero estas alternativas…») NO es una negación seca: el modelo
 * está presentando opciones reales y las tarjetas se quedan. Tampoco
 * lo es la que afirma el resultado actual aunque niegue el anterior.
 */
function replyDeniesResults(reply: string): boolean {
  const text = normalizeText(reply);
  if (!NO_RESULTS_RE.test(text)) return false;
  if (CONTRAST_RE.test(text)) return false;
  return !AFFIRM_RE.test(text);
}

const VERIFIED_DERIVATION_RE =
  /whatsapp|asesor|advisor|agente humano|human agent/;

/**
 * Negación de disponibilidad a secas («no tengo un servidor…», «no
 * hay…», «no tenemos…») al frente de la respuesta. Para un resultado
 * de familia INTERPRETADA (el cliente nombró el producto en
 * coloquial y la familia la fijó el significado: «servidor» =
 * grabador), el modelo a veces niega el nombre coloquial aunque las
 * tarjetas de abajo sean exactamente el producto pedido: esa
 * negación no es un hecho del catálogo, es el modelo desconociendo
 * el coloquialismo, y contradice el resultado validado igual que la
 * negación de un atributo verificado. Se mira solo el arranque de
 * la respuesta (donde vive la negación que manda al cliente a otra
 * parte), no una matización posterior legítima.
 */
const AVAILABILITY_DENIAL_RE =
  /no tengo|no hay|no tenemos|no contamos|no vendemos|no existe\b|don['’]?t have|we don['’]?t (have|carry)/;

/**
 * Portón del resultado VERIFICADO (cierre de texto, 2026-12-06): si la
 * vía determinista verificó los atributos duros contra la ficha
 * (precedencia 1 de catalog-context), el resultado es un hecho del
 * catálogo y el texto final NO puede contradecirlo: ni negación de
 * disponibilidad ni derivación a WhatsApp o a un asesor. Este portón
 * no pasa por las exenciones de replyDeniesResults, y ahí estaba la
 * falla: AFFIRM_RE dejaba pasar «No tengo información sobre cámaras
 * analógicas Hikvision. Puedo ofrecerte pasar a WhatsApp con un
 * asesor…» como si afirmara un producto, porque su alternativa
 * «puedo ofrecerte» no exige objeto — lo ofrecido era WhatsApp, no un
 * producto — y la sustitución factual nunca se disparaba en ese
 * camino: las tarjetas IP de 5 MP salían perfectas bajo un texto que
 * las negaba y derivaba a WhatsApp (reproducido por Orbe tras la
 * ronda 3; en otra corrida de la misma sesión la negación salió seca
 * y la sustitución sí se disparó: el resultado dependía de la
 * redacción del modelo, no del estado). La regla se ata al ESTADO
 * verificado del resultado, no a la frase: con tarjetas verificadas,
 * cualquier negación o derivación en el texto lo sustituye la
 * presentación factual de las tarjetas.
 */
function replyContradictsVerifiedResult(reply: string): boolean {
  const text = normalizeText(reply);
  return NO_RESULTS_RE.test(text) || VERIFIED_DERIVATION_RE.test(text);
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/;

function detectContact(message: string): { email?: string; phone?: string } {
  const email = message.match(EMAIL_RE)?.[0];
  const phone = message.match(PHONE_RE)?.[0];
  return { email, phone };
}

/** Registro best-effort: si la tabla aún no existe, se ignora en silencio. */
async function persistMessage(input: {
  sessionId: string;
  locale: Locale;
  role: "user" | "assistant";
  content: string;
  contact?: { email?: string; phone?: string; leadSynced?: boolean };
}): Promise<void> {
  try {
    const admin = createSupabaseAdminClient();
    const { data: existing, error: lookupError } = await admin
      .from("chat_conversations")
      .select("id")
      .eq("session_id", input.sessionId)
      .maybeSingle();
    if (lookupError) return;

    let conversationId = existing?.id as string | undefined;
    if (!conversationId) {
      const { data: created, error: insertError } = await admin
        .from("chat_conversations")
        .insert({
          session_id: input.sessionId,
          locale: input.locale,
          visitor_email: input.contact?.email ?? null,
          visitor_phone: input.contact?.phone ?? null,
          lead_synced_at: input.contact?.leadSynced ? new Date().toISOString() : null,
        })
        .select("id")
        .single();
      if (insertError || !created) return;
      conversationId = created.id as string;
    } else if (input.contact?.email || input.contact?.phone) {
      await admin
        .from("chat_conversations")
        .update({
          visitor_email: input.contact.email ?? undefined,
          visitor_phone: input.contact.phone ?? undefined,
          lead_synced_at: input.contact.leadSynced
            ? new Date().toISOString()
            : undefined,
          updated_at: new Date().toISOString(),
        })
        .eq("id", conversationId);
    }

    await admin.from("chat_messages").insert({
      conversation_id: conversationId,
      role: input.role,
      content: input.content.slice(0, 4000),
    });
  } catch (error) {
    console.warn("[chat] no se pudo registrar el mensaje:", error);
  }
}

async function syncLeadToCrm(input: {
  email?: string;
  phone?: string;
  message: string;
  history: ChatHistoryItem[];
}): Promise<void> {
  const transcript = [...input.history.slice(-6), { role: "user" as const, content: input.message }]
    .map((m) => `${m.role === "user" ? "Cliente" : "Asistente"}: ${m.content}`)
    .join("\n")
    .slice(0, 3000);
  await upsertGhlContact({
    email: input.email,
    phone: input.phone ?? null,
    tags: ["lead-web", "lead-chat"],
    source: "Sitio web - Chat de la tienda",
    note: `Contacto dejado en el chat de la tienda.\n\nConversación:\n${transcript}`,
  });
}

export async function handleChatMessage(
  req: Request,
  input: ChatServiceInput,
): Promise<ChatServiceResult> {
  const ip = getClientIp(req);
  if (
    !checkRateLimit(`chat-ip:${ip}`, 30, 10 * 60 * 1000) ||
    !checkRateLimit(`chat-session:${input.sessionId}`, 40, 60 * 60 * 1000)
  ) {
    throw new ChatRateLimitError();
  }

  const { locale } = input;
  const message = input.message.slice(0, MAX_MESSAGE_CHARS);
  const history: ChatHistoryItem[] = input.history
    .slice(-MAX_HISTORY_FOR_MODEL)
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, MAX_MESSAGE_CHARS),
      shownSkus: Array.isArray(m.shownSkus)
        ? m.shownSkus
            .filter((s): s is string => typeof s === "string")
            .map((s) => s.slice(0, 80))
            .slice(0, 8)
        : undefined,
    }));

  // Contacto dejado por el cliente -> lead al CRM (nunca lanza).
  // La sincronización del lead y la persistencia del mensaje NO
  // bloquean la respuesta (auditoría ronda 2, latencia): el lead
  // corre en paralelo con la recuperación del catálogo y solo se
  // espera antes de construir el prompt, que es donde se usa; el
  // registro del mensaje del cliente es best-effort y va sin
  // esperar, porque persistMessage ya traga sus propios errores.
  const contact = detectContact(message);
  const leadSyncPromise =
    contact.email || contact.phone
      ? syncLeadToCrm({ ...contact, message, history })
          .then(() => true)
          .catch(() => false)
      : null;

  const handoff = detectHandoff(message);

  // PUERTA SOCIAL (2026-12-16): un saludo o fórmula social a
  // secas se responde en el acto, sin construir el contexto de
  // catálogo y sin llamar al modelo: cero tarjetas y sin la
  // latencia del turno de producto. Con datos de contacto en el
  // mensaje no entra (ese turno es un lead y sigue su vía).
  const socialKind =
    !contact.email && !contact.phone
      ? detectSocialMessage(message)
      : null;
  if (socialKind) {
    const socialText = socialReply(socialKind, message, locale);
    void persistMessage({
      sessionId: input.sessionId,
      locale,
      role: "user",
      content: message,
    });
    void persistMessage({
      sessionId: input.sessionId,
      locale,
      role: "assistant",
      content: socialText,
    });
    return {
      reply: socialText,
      products: [],
      whatsappUrl: buildChatWhatsappUrl(
        locale === "en"
          ? `Hi, I was using the store chat and I need help with: ${message}`
          : `Hola, estaba en el chat de la tienda y necesito ayuda con: ${message}`,
      ),
      handoff: false,
      llmConfigured: isChatLlmConfigured(),
    };
  }

  const catalogPromise = buildChatCatalogContext(
    message,
    locale,
    history
      .filter((m) => m.role === "user")
      .slice(-6)
      .map((m) => m.content),
    history
      .filter((m) => m.role === "assistant")
      .slice(-1)
      .map((m) => m.content)[0],
    history,
  );
  let leadSynced = false;
  if (leadSyncPromise) leadSynced = await leadSyncPromise;
  const catalog = await catalogPromise;

  void persistMessage({
    sessionId: input.sessionId,
    locale,
    role: "user",
    content: message,
    contact: { ...contact, leadSynced },
  });

  const whatsappUrl = buildChatWhatsappUrl(
    locale === "en"
      ? `Hi, I was using the store chat and I need help with: ${message}`
      : `Hola, estaba en el chat de la tienda y necesito ayuda con: ${message}`,
  );

  const llmConfigured = isChatLlmConfigured();
  let reply: string | null = null;

  if (llmConfigured) {
    const systemPrompt = [
      getChatSystemPrompt(locale),
      leadSynced
        ? locale === "en"
          ? "\nCONTACT DETAILS RECEIVED: the customer just left their contact details in this message and the system ALREADY saved them as a lead. Thank them briefly and confirm an advisor will reach out. NEVER say you cannot take or save personal information: it is already registered."
          : "\nDATOS DE CONTACTO RECIBIDOS: el cliente acaba de dejar sus datos en este mensaje y el sistema YA los guardó como lead. Dale las gracias en breve y confírmale que un asesor lo va a contactar. NUNCA digas que no puedes tomar ni guardar datos personales: ya quedaron registrados."
        : "",
      catalog.conversationState
        ? `\nESTADO DE LA CONVERSACIÓN (memoria de esta sesión: lo ya pedido y lo ya mostrado; úsalo para referencias, correcciones y continuidad):\n${catalog.conversationState}`
        : "",
      catalog.contextText
        ? `\nCONTEXTO DEL CATÁLOGO PARA ESTA CONSULTA:\n${catalog.contextText}`
        : "\nCONTEXTO DEL CATÁLOGO: la búsqueda no encontró productos relacionados con esta consulta. Si el cliente busca un producto, dile que no lo ves en el catálogo y ofrécele WhatsApp; no inventes existencias.",
      handoff
        ? "\nEl cliente parece necesitar a un asesor humano: ofrécele con naturalidad pasar a WhatsApp al final de tu respuesta."
        : "",
    ].join("\n");

    const modelMessages: ChatLlmMessage[] = [
      ...history.map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: message },
    ];
    reply = await generateChatReply({
      systemPrompt,
      messages: modelMessages,
    });
  }

  // Coherencia texto-tarjetas: sin contexto de catálogo no hay tarjetas,
  // y si la respuesta niega tener resultados tampoco. Adjuntar productos
  // cuando la búsqueda no encontró nada relacionado (o cuando la
  // respuesta dice que no hay información) pega tarjetas ajenas a la
  // pregunta, como los grabadores tras una consulta de motores de portón
  // o los soportes Hikvision tras pedir PTZ que no fueran Hikvision.
  // EXCEPCIÓN VERIFICADA: si la vía determinista verificó los atributos
  // duros contra la ficha (precedencia 1), el resultado es un hecho del
  // catálogo y la negación del modelo —que a veces se ancla en lo que
  // el cliente pidió en turnos anteriores y niega lo que el contexto
  // sí trae, como el «no tengo cámaras análogas» tras el «5 no
  // análoga» de Jose— no lo veta: las tarjetas se quedan y el texto
  // se sustituye por su presentación factual. La sustitución se
  // dispara por el portón del resultado verificado
  // (replyContradictsVerifiedResult: negación O derivación, sin las
  // exenciones de replyDeniesResults), no solo por la negación seca.
  const deniedResults = reply ? replyDeniesResults(reply) : false;
  // Resultado de familia interpretada: las tarjetas validaron contra
  // el catálogo con la familia que fijó el significado, así que
  // comparte el portón del resultado verificado — una negación del
  // nombre coloquial no puede vetarlo ni quedar como texto sobre
  // las tarjetas correctas.
  const interpretedResult =
    catalog.interpretedFamily === true && catalog.cards.length > 0;
  // Resultado de familia/dispositivo verificado: el pool salió
  // FILTRADO por la familia o el dispositivo que la capa
  // determinista identificó (el DoorProtect ante «sensor de
  // puerta», el hub ante «el cerebro de la alarma»), así que las
  // tarjetas SON de la familia pedida por construcción y la
  // negación de la familia en el texto («no tengo un sensor de
  // puerta específico, pero estas alternativas…») es falsa por
  // construcción. Comparte el portón, pero su sustitución es
  // NEUTRA: no afirma que cumplan cada atributo, solo presenta lo
  // que el catálogo tiene para el pedido.
  const familyResult =
    catalog.familyVerified === true && catalog.cards.length > 0;
  const verifiedResult =
    (catalog.verified === true || interpretedResult || familyResult) &&
    catalog.cards.length > 0;
  const effectiveCards =
    catalog.contextText && (!deniedResults || verifiedResult)
      ? catalog.cards
      : [];
  const verifiedTextConflict =
    reply !== null && verifiedResult
      ? replyContradictsVerifiedResult(reply) ||
        ((interpretedResult || familyResult) &&
          AVAILABILITY_DENIAL_RE.test(normalizeText(reply).slice(0, 160)))
      : false;
  if (reply && verifiedResult && (deniedResults || verifiedTextConflict)) {
    const priceLabel = locale === "en" ? "price" : "precio";
    const lines = effectiveCards
      .slice(0, 4)
      .map((c) => {
        // Con configuración resuelta, la línea dice cámaras
        // incluidas y disco: nada de «8 canales» ambiguo en el
        // texto (defecto 2026-12-17).
        const configLabel = c.config
          ? locale === "en"
            ? ` — configuration: ${c.config.cameras} cameras included, ${kitDiskLabel(c.config.hardDrive, locale)}`
            : ` — configuración: ${c.config.cameras} cámaras incluidas, ${kitDiskLabel(c.config.hardDrive, locale)}`
          : "";
        return `- ${c.name} (SKU ${c.sku}, ${c.brand}) — ${priceLabel} $${c.price.toFixed(2)}${configLabel}`;
      })
      .join("\n");
    const claimsMatch =
      catalog.verified === true || interpretedResult;
    reply = [
      claimsMatch
        ? locale === "en"
          ? "Here are the catalog options that match what you asked for:"
          : "Aquí tienes las opciones del catálogo que cumplen lo que pediste:"
        : locale === "en"
          ? "Here is what the catalog has for what you asked:"
          : "Esto es lo que el catálogo tiene para lo que pediste:",
      lines,
    ].join("\n");
  }

  // GARANTÍA DE LA REFERENCIA A LO MOSTRADO (auditoría 2026-12-13):
  // si el contexto resolvió determinísticamente la tarjeta a la
  // que el cliente se refiere («la segunda» → la segunda tarjeta
  // enseñada), el texto final tiene que hablar de ESA tarjeta. Si
  // la respuesta del modelo no la identifica ni por su SKU ni por
  // su precio, está hablando de otro producto (en la auditoría,
  // de la cámara componente del kit recomendado) y se sustituye
  // por la presentación factual de la tarjeta referida, con el
  // mismo patrón de la sustitución del resultado verificado.
  if (reply && catalog.referredCard) {
    const ref = catalog.referredCard;
    const pricePlain = ref.price.toFixed(2);
    const priceGrouped = ref.price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const identifiesRef =
      reply.includes(ref.sku) ||
      reply.includes(pricePlain) ||
      reply.includes(priceGrouped);
    if (!identifiesRef) {
      reply =
        locale === "en"
          ? `The one you are pointing to is ${ref.name} (SKU ${ref.sku}, ${ref.brand}) — price $${pricePlain}.`
          : `La que señalas es ${ref.name} (SKU ${ref.sku}, ${ref.brand}) — precio $${pricePlain}.`;
    }
  }

  // GARANTÍA DEL MODELO EXACTO (auditoría ronda 2): si el cliente
  // escribió un modelo que existe y la capa de catálogo lo fijó,
  // el texto final lo presenta con su precio aunque el modelo de
  // lenguaje se vaya por los parecidos. Se antepone la línea
  // factual sin borrar el resto de la respuesta.
  if (reply && catalog.exactCard) {
    const exact = catalog.exactCard;
    const pricePlain = exact.price.toFixed(2);
    const priceGrouped = exact.price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const identifiesExact =
      reply.includes(exact.sku) ||
      reply.includes(pricePlain) ||
      reply.includes(priceGrouped);
    if (!identifiesExact) {
      reply = [
        locale === "en"
          ? `Yes, we have the ${exact.name} (SKU ${exact.sku}, ${exact.brand}) — price $${pricePlain}.`
          : `Sí, tenemos el ${exact.name} (SKU ${exact.sku}, ${exact.brand}) — precio $${pricePlain}.`,
        reply,
      ].join("\n\n");
    }
  }

  // GARANTÍA DE LA CONFIGURACIÓN EXACTA (defectos 2026-12-17): si
  // la capa de catálogo resolvió la configuración que el cliente
  // pidió (N cámaras y disco) contra las variantes, el texto final
  // tiene que citar el precio de ESA configuración y decir las
  // cámaras incluidas y el disco. Si el modelo citó el precio de
  // otra configuración (el caso verificado: $1,150 de la de 8
  // cámaras por un kit de 6 que cuesta $980) o no citó el precio,
  // se antepone la línea factual de la configuración pedida.
  const kitConfig = catalog.kitConfigCard?.config;
  if (reply && catalog.kitConfigCard && kitConfig) {
    const kit = catalog.kitConfigCard;
    const cfg = kitConfig;
    const pricePlain = kit.price.toFixed(2);
    const priceGrouped = kit.price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const citesConfigPrice =
      reply.includes(pricePlain) || reply.includes(priceGrouped);
    if (!citesConfigPrice) {
      reply = [
        locale === "en"
          ? `The ${kit.name} (SKU ${kit.sku}, ${kit.brand}) with the ${cfg.cameras} cameras you asked for and ${kitDiskLabel(cfg.hardDrive, locale)} costs $${pricePlain}: the kit includes the ${cfg.cameras} cameras.`
          : `El ${kit.name} (SKU ${kit.sku}, ${kit.brand}) con las ${cfg.cameras} cámaras que pediste y ${kitDiskLabel(cfg.hardDrive, locale)} cuesta $${pricePlain}: el kit incluye las ${cfg.cameras} cámaras.`,
        reply,
      ].join("\n\n");
    }
  }

  if (!reply) {
    // Respaldo amable (sin proveedor LLM o con fallo): no se fingen
    // respuestas; se muestran los resultados reales de la búsqueda del
    // sitio cuando existen y se ofrece el canal humano.
    const parts = [translate(locale, "storefront.chat.fallback")];
    if (effectiveCards.length > 0) {
      parts.push(translate(locale, "storefront.chat.fallbackWithResults"));
    }
    reply = parts.join("\n\n");
  }

  // ACUSE DE CONTACTO GARANTIZADO: si el cliente dejó correo o
  // teléfono, el lead YA quedó guardado en el CRM y la respuesta
  // tiene que decirlo. El modelo a veces lo ignora y se pone a
  // listar productos (visto en vivo en inglés, 2026-12-12): si el
  // texto final no acusa recibo, se antepone el acuse.
  if (
    leadSynced &&
    reply &&
    !/gracias|thank|asesor|advisor|contactar|reach out|get in touch/i.test(reply)
  ) {
    reply = [
      locale === "en"
        ? "Thank you! I saved your contact details and an advisor will reach out to you."
        : "¡Gracias! Ya guardé tus datos y un asesor te va a contactar.",
      reply,
    ].join("\n\n");
  }

  // LA TARJETA RECOMENDADA EN EL TEXTO VA PRIMERA (auditoría
  // 2026-12-13): el modelo recomendaba el kit Uniview de $278.99
  // y las tarjetas lo dejaban en sexto lugar, detrás de cinco
  // kits más caros: lo primero que el cliente veía no era lo
  // recomendado. Si la respuesta nombra por su SKU una tarjeta
  // que no es la primera, esa tarjeta abre la fila; el resto
  // conserva su orden. Sin mención de SKU no se toca nada.
  let finalCards = effectiveCards;
  if (reply && effectiveCards.length > 1) {
    const text = normalizeText(reply);
    let bestIdx = -1;
    let bestPos = Infinity;
    effectiveCards.forEach((card, idx) => {
      const pos = text.indexOf(normalizeText(card.sku));
      if (pos >= 0 && pos < bestPos) {
        bestPos = pos;
        bestIdx = idx;
      }
    });
    if (bestIdx > 0) {
      finalCards = [
        effectiveCards[bestIdx],
        ...effectiveCards.filter((_, i) => i !== bestIdx),
      ];
    }
  }
  // El modelo exacto pedido por el cliente abre siempre la fila:
  // es la respuesta a su pregunta, por encima de cualquier otra
  // tarjeta que el texto mencione antes.
  if (catalog.exactCard) {
    const exactIdx = finalCards.findIndex((c) => c.id === catalog.exactCard?.id);
    if (exactIdx > 0) {
      finalCards = [
        finalCards[exactIdx],
        ...finalCards.filter((_, i) => i !== exactIdx),
      ];
    }
  }

  // SIN TARJETAS NO CITADAS EN LOS KITS POR CANTIDAD (defecto
  // 2026-12-17): cuando el turno resolvió la configuración exacta
  // pedida, las tarjetas que el texto final no cita de ninguna
  // forma (ni SKU, ni precio, ni un modelo de su nombre) no se
  // pegan: en la ronda nocturna salió una tarjeta extra que el
  // texto ni mencionaba junto al kit de 6 cámaras. La tarjeta de
  // la configuración pedida se conserva siempre y abre la fila.
  if (reply && catalog.kitConfigCard && finalCards.length > 1) {
    const text = normalizeText(reply);
    // Copia ya estrechada a string: dentro del cierre `cited` el
    // compilador pierde el estrechamiento de `reply` (string | null)
    // y el build de producción fallaba en este punto (2026-12-17).
    const replyText: string = reply;
    const cited = (card: ChatProductCard): boolean => {
      if (text.includes(normalizeText(card.sku))) return true;
      if (
        replyText.includes(card.price.toFixed(2)) ||
        replyText.includes(
          card.price.toLocaleString("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }),
        )
      ) {
        return true;
      }
      // El token de modelo PRINCIPAL del nombre (el más largo con
      // dígito): los tokens secundarios se comparten entre kits
      // hermanos (el mismo grabador aparece en varios nombres) y
      // dejaban pasar tarjetas que el texto no citaba.
      const modelTokens = normalizeText(card.name)
        .split(/[^a-z0-9]+/)
        .filter((tok) => tok.length >= 5 && /\d/.test(tok))
        .sort((a, b) => b.length - a.length);
      return modelTokens.length > 0 && text.includes(modelTokens[0]);
    };
    const kept = finalCards.filter(
      (card, idx) => idx === 0 || card.id === catalog.kitConfigCard?.id || cited(card),
    );
    if (kept.length > 0) finalCards = kept;
    const kitIdx = finalCards.findIndex(
      (c) => c.id === catalog.kitConfigCard?.id,
    );
    if (kitIdx > 0) {
      finalCards = [
        finalCards[kitIdx],
        ...finalCards.filter((_, i) => i !== kitIdx),
      ];
    }
  }

  // GARANTÍA DE RECOGIDA (defecto 2026-12-17): en un turno de
  // recogida o visita, la respuesta final lleva SIEMPRE la
  // dirección y el horario de la tienda. Con historial previo el
  // modelo a veces daba solo el horario y omitía la dirección: si
  // la dirección no está en el texto, se añade la línea factual.
  if (reply && catalog.pickupTopic) {
    const hasAddress = /11629|216th|216 st/i.test(reply);
    if (!hasAddress) {
      reply = [
        reply,
        locale === "en"
          ? "You can pick it up at the store: 11629 SW 216th St, Miami, FL 33170, Monday to Friday, 8 AM to 5 PM."
          : "Puedes recogerlo en la tienda: 11629 SW 216th St, Miami, FL 33170, de lunes a viernes, de 8 AM a 5 PM.",
      ].join("\n\n");
    }
  }

  // Red de seguridad final: ninguna etiqueta de tipo de precio
  // («público», «de compañía», «public/business price») sale al
  // cliente, venga de la capa que venga.
  reply = sanitizePriceLabels(reply);

  // ALINEACIÓN TEXTO↔TARJETAS (defecto cazado por Jose en vivo,
  // 2026-12-20): el texto final listaba 4 motores en un orden y
  // las tarjetas enseñaban 6 productos en el orden de puntuación:
  // lo que el cliente leía no era lo que veía. Ya existían piezas
  // parciales (la tarjeta recomendada va primera; en los kits por
  // cantidad se caen las no citadas), pero nada cerraba el turno
  // completo. Regla de cierre: si el texto final cita al menos
  // DOS tarjetas (por su SKU, por el token de modelo principal de
  // su nombre o por su precio), las tarjetas SON esa lista:
  // exactamente las citadas, en el orden en que el texto las
  // nombra. Con menos de dos citas no se toca nada (una mención
  // en prosa no convierte el resto en sobrante).
  if (reply && finalCards.length > 1) {
    const raw = reply.toLowerCase();
    const citePos = (card: ChatProductCard): number => {
      let best = -1;
      const consider = (pos: number) => {
        if (pos >= 0 && (best < 0 || pos < best)) best = pos;
      };
      consider(raw.indexOf(card.sku.toLowerCase()));
      const modelTokens = card.name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((tok) => tok.length >= 5 && /\d/.test(tok))
        .sort((a, b) => b.length - a.length);
      if (modelTokens.length > 0) consider(raw.indexOf(modelTokens[0]));
      const pricePlain = card.price.toFixed(2);
      if (reply && reply.includes(pricePlain)) {
        consider(raw.indexOf(pricePlain));
      }
      const priceGrouped = card.price.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      if (reply && reply.includes(priceGrouped)) {
        consider(raw.indexOf(priceGrouped.toLowerCase()));
      }
      return best;
    };
    const cited = finalCards
      .map((card, i) => ({ card, i, pos: citePos(card) }))
      .filter((e) => e.pos >= 0);
    if (cited.length >= 2) {
      cited.sort((a, b) => a.pos - b.pos || a.i - b.i);
      finalCards = cited.map((e) => e.card);
    }
  }

  void persistMessage({
    sessionId: input.sessionId,
    locale,
    role: "assistant",
    content: reply,
  });

  // Botón de WhatsApp AUTOMÁTICO (queja de Jose, 2026-12-06): el
  // cliente no tiene que pedir hablar con un asesor; el botón sale
  // solo en TODA respuesta sin resultado útil — la búsqueda de
  // producto no devolvió tarjetas, la respuesta es un «no tengo
  // información» o el tema deriva a un asesor por política. Con
  // tarjetas útiles no se fuerza el botón (la cabecera del chat ya
  // lleva el enlace permanente).
  // Si el propio texto OFRECE pasar a WhatsApp con un asesor («puedo
  // ofrecerte pasar a WhatsApp…»), el botón tiene que existir:
  // prometerlo sin renderizarlo deja al cliente sin el canal que la
  // respuesta le acaba de ofrecer (caso «¿reparan computadoras?»,
  // un servicio que la tienda no presta y cuya única salida útil es
  // el asesor).
  const replyOffersHandoff =
    reply !== null && /whatsapp|asesor|advisor/.test(normalizeText(reply));
  const finalHandoff =
    handoff ||
    (effectiveCards.length === 0 &&
      (deniedResults || catalog.productSearch === true || replyOffersHandoff));

  return {
    reply,
    products: finalCards,
    whatsappUrl,
    handoff: finalHandoff,
    llmConfigured,
  };
}
