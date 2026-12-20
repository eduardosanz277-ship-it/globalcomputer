import "server-only";

import type { Locale } from "@/components/i18n/translations";
import { plainTextFromHtml } from "@/lib/plainTextFromHtml";
import { interpretChatIntent, type ChatIntent } from "@/lib/chat/intent";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { getCatalogSearchSuggestions } from "@/modules/catalog/catalog-search.service";
import { listAccessoryStorefrontProducts } from "@/modules/catalog/storefront-product-accessories.service";
import { getStorefrontProductDetailById } from "@/modules/catalog/storefront-product-detail.service";
import {
  storefrontLocalizedText,
  storefrontProductDisplayName,
} from "@/modules/catalog/storefront-product.shared";
import { listProductVariants } from "@/modules/catalog/storefront-product-variants.service";

/**
 * Contexto de catálogo para el chatbot. REGLA DE SEGURIDAD: los DTO de
 * este módulo NUNCA incluyen price_business, stock ni ningún dato interno;
 * solo el precio (price_client) puede salir hacia el modelo o
 * hacia el widget.
 *
 * La recuperación es consciente de ATRIBUTOS: detecta marca, resolución,
 * visión nocturna a color (ColorVu), audio/micrófono, formato, tipo de
 * producto, canales y PoE en el mensaje (y en el historial reciente), y
 * rankea los productos reales del catálogo por cuántos atributos cumplen,
 * para que al modelo le lleguen candidatas válidas y no palabras sueltas.
 * Si no se detecta ningún atributo, se usa la búsqueda por palabras clave
 * de siempre.
 *
 * UNIVERSO Y EVIDENCIA (regla de Jose: «debe saber todos los datos de la
 * tienda»): la búsqueda cubre TODOS los productos activos, sin exclusiones
 * por marca (la marca solo acota cuando el cliente la pide), y la
 * puntuación de cada candidato se hace contra su registro COMPLETO:
 * nombre ES/EN, marca, tipo, descripción ES y EN íntegras, ficha técnica
 * completa (specifications y specifications_en, sin truncar), precio
 * público y los nombres de sus compatibilidades/accesorios documentados.
 * Lo único recortado es el texto que se le pasa al modelo de los pocos
 * candidatos ya elegidos, nunca la evidencia con la que se puntúa.
 */

/**
 * Configuración EXACTA de un kit configurable resuelta contra sus
 * variantes: el cliente pidió N cámaras (y quizá un disco) y el
 * precio de la tarjeta ya es el de ESA variante, no el de la
 * configuración por defecto del producto (defecto 2026-12-17: al
 * pedir 6 cámaras el chat citaba los $1,150 de la configuración de
 * 8 cuando la de 6 cuesta $980).
 */
export type ChatKitConfig = {
  cameras: number;
  /** Valor del disco tal como lo nombra la variante («2TB», «No Hard Drive»). */
  hardDrive: string;
  variantSku: string;
};

export type ChatProductCard = {
  id: string;
  name: string;
  sku: string;
  brand: string;
  price: number;
  url: string;
  imageUrl: string | null;
  /** Presente cuando el precio ya corresponde a la configuración pedida. */
  config?: ChatKitConfig;
};

export type ChatCatalogContext = {
  cards: ChatProductCard[];
  contextText: string;

  /** Atributos pedidos que cumple el mejor candidato (vía atributos). */
  topScore?: number;
  /** El mejor candidato cumple todos los atributos duros pedidos. */
  topHardOk?: boolean;
  /**
   * El mejor candidato valida TODOS los atributos pedidos (duros y
   * blandos) contra su registro: el resultado es tan hecho del
   * catálogo como el de precedencia 1 aunque ningún atributo sea
   * «duro» (la cámara ColorVu ante «que de noche se vea a color»).
   */
  topFullMatch?: boolean;
  /** Peso del rescate por nombre del mejor candidato (vía atributos). */
  topRescue?: number;
  /** Conceptos que el mejor candidato lleva en su nombre (vía conceptos). */
  topNameHits?: number;
  /**
   * Hubo una búsqueda de producto real (atributos deterministas
   * detectados o conceptos interpretados), aunque no devolviera
   * nada: el servicio lo usa para ofrecer el botón de WhatsApp
   * cuando la respuesta se queda sin resultado útil.
   */
  productSearch?: boolean;
  /**
   * La tarjeta principal cuya configuración exacta (cámaras y disco)
   * se resolvió contra las variantes del producto: su `price` ya es
   * el de la configuración que el cliente pidió. El servicio la usa
   * para garantizar que el texto cite ESE precio y para no pegar
   * tarjetas que el texto no cita (defectos 2026-12-17).
   */
  kitConfigCard?: ChatProductCard;
  /**
   * El turno es de RECOGIDA en tienda (puerta de políticas): el
   * servicio garantiza que la respuesta final lleve siempre la
   * dirección y el horario, también con historial previo, donde el
   * modelo a veces daba solo el horario (defecto 2026-12-17).
   */
  pickupTopic?: boolean;
  /**
   * El resultado salió de la precedencia 1: el mejor candidato
   * cumple TODOS los atributos duros pedidos, verificados contra
   * su registro. Es un resultado determinista: una negación del
   * modelo (que a veces se ancla en lo pedido en turnos anteriores
   * y niega lo que el contexto sí trae) no puede vetarlo.
   */
  verified?: boolean;
  /**
   * La familia del resultado la fijó la interpretación por
   * significado (el cliente dijo «servidor» y la familia es
   * grabadores): el servicio lo usa para que el texto no niegue el
   * nombre coloquial sobre las tarjetas correctas.
   */
  interpretedFamily?: boolean;
  /**
   * La familia (o el dispositivo de alarma) del resultado quedó
   * fijada por la capa determinista y el pool salió FILTRADO por
   * ella: las tarjetas pertenecen a la familia pedida por
   * construcción, así que una negación de la familia en el texto
   * («no tengo un sensor de puerta específico…» sobre el
   * DoorProtect) es falsa por construcción y el servicio la
   * sustituye por una presentación neutra de las tarjetas.
   */
  familyVerified?: boolean;
  /**
   * La tarjeta a la que el cliente se refiere con una referencia a
   * lo MOSTRADO («la segunda», «la opción 2»), resuelta
   * determinísticamente contra los SKU enseñados en el turno
   * anterior. El servicio la usa para garantizar que el texto
   * final hable de ESA tarjeta y no de otro producto (auditoría
   * 2026-12-13: «cuanto cuesta la segunda?» respondió con la
   * cámara componente del kit recomendado, no con la segunda
   * tarjeta en pantalla).
   */
  referredCard?: ChatProductCard;
  /**
   * Producto localizado por un modelo exacto escrito por el cliente
   * (auditoría ronda 2): el servicio garantiza que la respuesta lo
   * presente con su precio si el modelo de lenguaje lo omite.
   */
  exactCard?: ChatProductCard;
  /**
   * Memoria de la sesión para el modelo que redacta la respuesta:
   * la necesidad acumulada según la conversación y los productos
   * ya mostrados, numerados por turno. El servicio lo añade al
   * prompt del sistema para que las referencias («la segunda»,
   * «ese») y las correcciones se resuelvan contra lo hablado, no
   * contra el turno suelto. Solo lleva datos públicos (nombre,
   * SKU, precio) resueltos contra el catálogo vivo.
   */
  conversationState?: string;
};

/**
 * Turno de la conversación tal como lo manda el widget: el texto y,
 * en los turnos del asistente que enseñaron tarjetas, los SKU
 * mostrados EN ORDEN. Es la fuente exacta de «qué se le enseñó al
 * cliente» (la prosa de la respuesta no siempre nombra los modelos).
 */
export type ChatConversationTurn = {
  role: "user" | "assistant";
  content: string;
  shownSkus?: string[];
};

const MAX_CARDS = 6;
const MAX_CONTEXT_PRODUCTS = 4;
const MAX_POOL_IDS = 360;

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Copia normalizada para puntuar: guiones y barras cuentan como espacios. */
function scoringText(value: string): string {
  return normalizeText(value).replace(/[-/]+/g, " ");
}

const STOPWORDS = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "en",
  "para", "por", "con", "sin", "que", "qué", "como", "cómo", "cuanto",
  "cuánto", "cuesta", "cuestan", "precio", "precios", "quiero", "necesito",
  "busco", "tienen", "tiene", "hay", "me", "mi", "mis", "su", "sus", "al",
  "lo", "es", "son", "y", "o", "a", "e", "the", "a", "an", "of", "for",
  "with", "without", "what", "is", "are", "do", "you", "have", "i", "need",
  "want", "looking", "price", "cost", "much", "how",
]);

/** Consultas candidatas a partir del mensaje libre del cliente. */
function candidateQueries(message: string): string[] {
  const queries: string[] = [];
  const push = (q: string) => {
    const clean = q.trim().slice(0, 80);
    if (clean.length >= 2 && !queries.includes(clean)) queries.push(clean);
  };

  push(message);

  // Tokens tipo SKU/modelo (contienen dígito): DS-2CD2183G2, X915S, IPC2122…
  const skuTokens = message.match(/[A-Za-z0-9][A-Za-z0-9\-/]{3,}/g) ?? [];
  for (const token of skuTokens) {
    if (/\d/.test(token)) push(token);
  }

  // Palabras con contenido (sin stopwords), solas y en parejas consecutivas.
  const words = normalizeText(message)
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  for (let i = 0; i < words.length - 1 && queries.length < 6; i++) {
    push(`${words[i]} ${words[i + 1]}`);
  }
  for (const word of words) {
    if (queries.length >= 7) break;
    push(word);
  }
  return queries.slice(0, 7);
}

/**
 * Relevancia mínima de una sugerencia del buscador frente a la consulta
 * que la trajo: el nombre, el SKU, la marca o la categoría del producto
 * deben compartir al menos una palabra con contenido de la consulta.
 * Sin esta puerta, el buscador devuelve relleno genérico (grabadores
 * para una pregunta de motores de portón) y el widget lo pega como
 * tarjetas aunque la respuesta diga que no hay información.
 */
function suggestionMatchesQuery(
  query: string,
  product: { title: string; sku: string; brand: string; category: string | null },
): boolean {
  const haystack = scoringText(
    `${product.title} ${product.sku} ${product.brand} ${product.category ?? ""}`,
  );
  const words = haystack.split(/\s+/);
  const normalizedQuery = scoringText(query);
  // Frase completa (solo si la consulta trae más de una palabra).
  if (
    normalizedQuery.includes(" ") &&
    normalizedQuery.length >= 3 &&
    haystack.includes(normalizedQuery)
  ) {
    return true;
  }
  const tokens = normalizedQuery
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return tokens.some((token) => {
    // Tokens tipo SKU/modelo (con dígito): coincidencia por subcadena.
    if (/\d/.test(token)) return haystack.includes(token);
    // Palabras: coincidencia de palabra completa o su plural. La
    // subcadena libre aceptaba «motor» dentro de «motorizado» y pegaba
    // cámaras de lente motorizado a una pregunta de motores de portón.
    return words.some(
      (w) => w === token || w === `${token}s` || w === `${token}es`,
    );
  });
}

async function searchCards(
  message: string,
  locale: Locale,
): Promise<ChatProductCard[]> {
  const byId = new Map<string, ChatProductCard>();
  for (const query of candidateQueries(message)) {
    if (byId.size >= MAX_CARDS) break;
    try {
      const suggestions = await getCatalogSearchSuggestions(query, locale);
      for (const product of suggestions.products) {
        if (byId.has(product.id)) continue;
        if (!suggestionMatchesQuery(query, product)) continue;
        byId.set(product.id, {
          id: product.id,
          name: product.title,
          sku: product.sku,
          brand: product.brand,
          price: product.price,
          url: product.url,
          imageUrl: product.imageUrl,
        });
        if (byId.size >= MAX_CARDS) break;
      }
    } catch (error) {
      console.error("[chat] fallo buscando en el catálogo:", error);
    }
  }
  return [...byId.values()];
}

/** Ficha resumida + accesorios documentados de un producto, como texto. */
/** El disco de una configuración, en palabras del cliente. */
export function kitDiskLabel(hardDrive: string, locale: Locale): string {
  if (hardDrive === "No Hard Drive") {
    return locale === "en" ? "no hard drive" : "sin disco duro";
  }
  return locale === "en" ? `hard drive ${hardDrive}` : `disco de ${hardDrive}`;
}

/** Etiqueta de la configuración resuelta de una tarjeta, para listados. */
function kitConfigLabel(card: ChatProductCard, locale: Locale): string {
  if (!card.config) return "";
  const disk = kitDiskLabel(card.config.hardDrive, locale);
  return locale === "en"
    ? ` — configuration requested: ${card.config.cameras} cameras included, ${disk}`
    : ` — configuración pedida: ${card.config.cameras} cámaras incluidas, ${disk}`;
}

/**
 * CONFIGURACIÓN EXACTA DE KITS (defectos 2026-12-17): cuando el
 * cliente pidió N cámaras, cada tarjeta configurable se resuelve
 * contra las variantes del producto: la variante con N cámaras y el
 * disco pedido (o, si no pidió disco, el disco de la configuración
 * por defecto del producto). El precio de la tarjeta pasa a ser el
 * de ESA variante y la tarjeta lleva `config`, para que ni el
 * modelo ni el widget citen el precio de otra configuración (el
 * caso verificado: kit de 6 cámaras citado a $1,150, el precio de
 * la configuración de 8, cuando la de 6 cuesta $980). Devuelve las
 * líneas de encabezado que fijan la regla para el modelo.
 */
async function resolveKitConfigurations(
  cards: ChatProductCard[],
  channels: number | null,
  kitDisk: string | null,
  locale: Locale,
): Promise<string[]> {
  if (channels === null || cards.length === 0) return [];
  let configured = 0;
  for (const card of cards) {
    try {
      const variants = await listProductVariants(card.id);
      const withCameras = variants.filter(
        (v) => v.option_values && typeof v.option_values.cameras === "string",
      );
      if (withCameras.length === 0) continue;
      const candidates = withCameras.filter(
        (v) => v.option_values.cameras === String(channels),
      );
      if (candidates.length === 0) continue;
      // La configuración por defecto del producto es la variante
      // cuyo precio coincide con el precio base de la tarjeta: su
      // disco es el que se cita cuando el cliente no nombró disco.
      const defaultVariant =
        withCameras.find(
          (v) => Math.abs(v.price_client - card.price) < 0.005,
        ) ?? null;
      const wantedDisk = kitDisk ?? defaultVariant?.option_values.hardDrive ?? null;
      const chosen =
        candidates.find((v) => v.option_values.hardDrive === wantedDisk) ??
        candidates[0];
      card.price = chosen.price_client;
      card.config = {
        cameras: channels,
        hardDrive: chosen.option_values.hardDrive ?? "",
        variantSku: chosen.sku,
      };
      // La tarjeta debe ATERRIZAR en la configuración pedida
      // (defecto crítico UX 2026-12-17, rondas 24-27: la tarjeta
      // citaba 6 cámaras/$980 pero su enlace abría la ficha en la
      // configuración por defecto de 8/$1,150). La variante elegida
      // viaja en la URL (`?v=<sku de la variante>`) y la ficha la
      // aplica al abrir; sin el parámetro, la ficha abre en su
      // configuración por defecto de siempre.
      card.url = `${card.url}${card.url.includes("?") ? "&" : "?"}v=${encodeURIComponent(chosen.sku)}`;
      configured += 1;
    } catch (error) {
      console.error("[chat] fallo resolviendo la configuración del kit:", error);
    }
  }
  if (configured === 0) return [];
  return [
    locale === "en"
      ? `EXACT CONFIGURATION (hard rule): the customer asked for ${channels} cameras. For each configurable kit below, the price shown IS the price of its configuration with ${channels} cameras and the hard drive stated in its line («configuration requested»): quote THAT price, say the kit INCLUDES the ${channels} cameras and name its hard drive. Do NOT quote the product's base price (it belongs to a different configuration) and do NOT present the kit size as «${channels} channels» alone: it is a kit of ${channels} cameras.`
      : `CONFIGURACIÓN EXACTA (regla dura): el cliente pidió ${channels} cámaras. El precio de cada kit configurable de abajo YA es el de su configuración con ${channels} cámaras y el disco indicado en su línea («configuración pedida»): cita ESE precio, di que el kit INCLUYE las ${channels} cámaras y nombra el disco. NO cites el precio base del producto (es de otra configuración) y NO presentes el tamaño del kit como «${channels} canales» a secas: es un kit de ${channels} cámaras.`,
  ];
}

async function productDetailText(
  card: ChatProductCard,
  locale: Locale,
): Promise<string> {
  try {
    const detail = await getStorefrontProductDetailById(card.id);
    if (!detail) return "";
    const name = storefrontProductDisplayName(detail, locale);
    const brand = storefrontLocalizedText(
      locale,
      detail.brand_name,
      detail.brand_name_en,
    );
    const description = plainTextFromHtml(
      locale === "en" ? detail.description_en ?? detail.description : detail.description,
    ).slice(0, 700);
    const specs = plainTextFromHtml(
      locale === "en"
        ? detail.specifications_en ?? detail.specifications
        : detail.specifications,
    ).slice(0, 1400);

    // Con configuración resuelta, el precio que manda es el de la
    // configuración pedida (el de la ficha base es de otra
    // configuración y NO se le muestra al modelo: era la fuente de
    // la cita errónea de $1,150 por un kit de 6 cámaras).
    const priceLine = card.config
      ? locale === "en"
        ? `Price: $${card.price.toFixed(2)} — this is the price of the configuration the customer asked for: ${card.config.cameras} cameras included, ${kitDiskLabel(card.config.hardDrive, locale)} (variant ${card.config.variantSku}).`
        : `Precio: $${card.price.toFixed(2)} — es el precio de la configuración que pidió el cliente: ${card.config.cameras} cámaras incluidas, ${kitDiskLabel(card.config.hardDrive, locale)} (variante ${card.config.variantSku}).`
      : `Precio: $${detail.price_client.toFixed(2)}`;
    const lines = [
      `PRODUCTO: ${name} (SKU ${detail.sku}, marca ${brand})`,
      priceLine,
      "Tarjeta: el cliente ve este producto en una tarjeta con foto, precio y enlace bajo tu respuesta; no escribas su URL.",
    ];
    if (description) lines.push(`Descripción: ${description}`);
    if (specs) lines.push(`Ficha técnica oficial: ${specs}`);

    const accessories = await listAccessoryStorefrontProducts(card.id);
    if (accessories.length > 0) {
      const accText = accessories
        .slice(0, 6)
        .map((acc) => {
          const accName = storefrontProductDisplayName(acc, locale);
          return `${accName} (SKU ${acc.sku}, $${acc.price_client.toFixed(2)})`;
        })
        .join("; ");
      lines.push(`Accesorios compatibles documentados por el fabricante: ${accText}`);
    }
    return lines.join("\n");
  } catch (error) {
    console.error("[chat] fallo cargando la ficha para el contexto:", error);
    return "";
  }
}

async function buildContextFromCards(
  cards: ChatProductCard[],
  locale: Locale,
  headerLines: string[] = [],
): Promise<ChatCatalogContext> {
  // Las fichas de detalle son independientes: en paralelo
  // (latencia 2026-12-15), conservando el orden de las tarjetas.
  const detailTexts = (
    await Promise.all(
      cards
        .slice(0, MAX_CONTEXT_PRODUCTS)
        .map((card) => productDetailText(card, locale)),
    )
  ).filter((text) => text.length > 0);

  const listing = cards
    .map(
      (c) =>
        `- ${c.name} (SKU ${c.sku}, ${c.brand}) — precio $${c.price.toFixed(2)}${kitConfigLabel(c, locale)} — ${c.url}`,
    )
    .join("\n");

  const contextText = [
    ...headerLines,
    "PRODUCTOS DEL CATÁLOGO RELACIONADOS CON LA CONSULTA (datos reales, precios):",
    listing,
    ...(detailTexts.length
      ? ["", "FICHAS DE LOS PRIMEROS RESULTADOS:", ...detailTexts]
      : []),
  ].join("\n");

  return { cards, contextText, kitConfigCard: cards.find((c) => c.config) };
}

/* ------------------------------------------------------------------ */
/* Detección de atributos                                              */
/* ------------------------------------------------------------------ */

type ProductFormat = "bullet" | "turret" | "dome" | "ptz";
type ProductKind =
  | "camera"
  | "kit"
  | "nvr"
  | "dvr"
  | "recorder"
  | "gate"
  | "intercom"
  | "alarm";
type Technology = "ip" | "analog";
type GateType = "sliding" | "swing";
/** Dispositivo de alarma pedido: contacto de puerta/ventana, PIR, etc. */
type AlarmDevice =
  | "door_contact"
  | "motion"
  | "smoke"
  | "flood"
  | "siren"
  | "glass"
  | "panic"
  | "extender"
  | "hub"
  | "keypad";

/** Dispositivos de acceso que no abren un portón (ver accessKind). */
type AccessKind =
  | "barrier"
  | "barrier-arm"
  | "barrier-panel"
  | "turnstile"
  | "bollard"
  | "parking-saver";

type DetectedAttributes = {
  brandIds: string[];
  brandLabels: string[];
  /** Familia detectada SOLO en el mensaje actual (sin herencia). */
  currentKind: ProductKind | null;
  /**
   * La familia (o el dispositivo) la fijó la INTERPRETACIÓN por
   * significado, no la palabra literal del cliente (pidió un
   * «servidor» y la familia es grabadores): el contexto debe decir
   * que los productos SON lo pedido, no «alternativas cercanas»,
   * o el modelo niega el nombre coloquial aunque enseñe el
   * producto correcto debajo.
   */
  interpretedFamily?: boolean;
  /** Dispositivo de alarma detectado SOLO en el mensaje actual. */
  currentAlarmDevice: AlarmDevice | null;
  /** Marcas que el cliente EXCLUYÓ («que no sea X»): filtro duro negativo. */
  excludedBrandIds: string[];
  excludedBrandLabels: string[];
  resolutionMp: number | null;
  colorNight: boolean;
  audio: boolean;
  autoTracking: boolean;
  /**
   * Atributos documentados en la ficha que el cliente pide en
   * lenguaje llano y que la interpretación LLM nombraba solo a
   * veces: energía solar, respaldo de energía (UPS) y cable de red
   * a granel (rollo/bobina). Como los demás atributos, se detectan
   * determinísticamente en el mensaje, traen al pool a TODO
   * producto cuyo registro los documenta y se verifican contra el
   * registro: el producto correcto entra y valida SIEMPRE, sin
   * depender de la frase que el intérprete emita ese turno.
   */
  solar: boolean;
  /**
   * Alimentación a batería («que funcione con bateria, sin
   * cables»): sin atributo rastreado, la capa determinista no
   * validaba nada y el modelo negaba sobre las tarjetas según la
   * corrida. La cámara solar documenta «Batería Integrada» en su
   * propio registro: valida como las demás fuentes de energía.
   */
  batteryPowered: boolean;
  powerBackup: boolean;
  bulkCable: boolean;
  /**
   * Clases de producto que el cliente nombra con su sustantivo y que
   * no tienen familia propia en ProductKind: el DISCO duro (sin
   * clase, la pregunta caía a grabadores porque «grabador» era la
   * única familia legible del mensaje), la FUENTE de poder /
   * transformador (caía a cámaras por «pa las camaras») y el
   * dispositivo BIOMÉTRICO de acceso (la huella quedaba como
   * concepto blando y el modelo negaba las terminales que sí
   * existen). Como solar/UPS/rollo: se detectan en el texto, traen
   * su evidencia al pool y validan DURO contra el nombre del
   * registro; si ningún producto valida la clase, la respuesta es
   * el cero honesto, nunca la familia vecina.
   */
  storageDevice: boolean;
  powerDevice: boolean;
  /**
   * Equipo de red como sustantivo (switch/router/access point):
   * «un swich poe pa conectar camaras» detectaba familia cámara
   * por la mención de propósito y la cámara con PoE salía como el
   * producto verificado, dejando los switches fuera.
   */
  networkDevice: boolean;
  biometric: boolean;
  /**
   * El cliente pidió un dispositivo de automatización de acceso que
   * NO es un motor de portón: la barrera vehicular, su brazo/pluma
   * suelto, su panel de control, un torniquete, un bolardo o un
   * salva-plazas. Cada uno es subclase de portones con registro
   * propio: sin clase, la mención de familia en el nombre («Panel
   * de control PARA una barrera…») validaba como si fuera el
   * dispositivo y el panel lideraba el pedido de barrera (defecto
   * hermano del UNIPARK, batería 2026-12-20 G8).
   */
  accessKind: AccessKind | null;
  /**
   * El cliente pidió la FOTOCELDA del portón (no el motor): es un
   * accesorio con nombre propio dentro de la familia, y sin clase
   * propia el operador (que sí es «de portón») le ganaba el primer
   * puesto por sopa de conceptos.
   */
  photocell: boolean;
  /**
   * Funciona SIN internet (auditoría UX ronda 2): el cliente pide
   * una cámara que opere sin red local; la respuesta real del
   * catálogo es la que documenta conexión CELULAR (4G/LTE). Sin
   * atributo, la pregunta salía con cámaras análogas baratas
   * presentadas como si cumplieran («venden camaras que funcionen
   * sin internet» → turrets Turbo HD).
   */
  offlineCapable: boolean;
  /**
   * Escenario exigente de cámaras (auditoría UX ronda 2): el
   * cliente describe un ÁREA de trabajo (parqueo, bodega, patio,
   * finca) con escala o noche. No filtra nada: reordena la
   * recomendación hacia lo que el escenario pide (IP, más
   * resolución, más alcance IR documentado) en vez de hacia el
   * precio más bajo («parqueo grande de noche» recomendaba
   * turrets análogas 2 MP de $35.99).
   */
  demandingScenario: boolean;
  format: ProductFormat | null;
  kind: ProductKind | null;
  /**
   * La clase-sustantivo del mensaje (disco/fuente/red) anuló la
   * familia porque el producto pedido ES la clase y la familia
   * solo iba de complemento («un disco de 4tb pa ese nvr»): la
   * fusión con el historial no debe resucitar esa familia.
   */
  classSubject?: boolean;
  alarmDevice: AlarmDevice | null;
  channels: number | null;
  /**
   * Disco pedido para la configuración de un kit, tal como se nombra
   * en las variantes («2TB», «No Hard Drive»…); null si el cliente no
   * nombró disco. Solo se usa para resolver el precio de la
   * configuración exacta de los kits configurables (defecto
   * 2026-12-17: el chat citaba el precio de la configuración por
   * defecto en vez del de la pedida).
   */
  kitDisk: string | null;
  /**
   * La cantidad de cámaras salió de un patrón SUELTO (un número
   * junto a las cámaras sin unidad ni verbo de conteo claro): el
   * turno se marca para que el modelo presente el kit de esa
   * cantidad Y pregunte si además quiere una resolución, sin
   * asumir megapíxeles (defecto cazado por Jose, 2026-12-16).
   */
  cameraCountAmbiguous: boolean;
  /**
   * Puertos pedidos de un equipo de red («switch de 8 puertos»):
   * el análogo a `channels` para switches/routers. Sin atributo
   * propio, el conteo no se validaba contra el registro y un
   * switch de 4 puertos salía como verificado ante un pedido de
   * 8 (pasada 2 de la reparación, 2026-12-15).
   */
  ports: number | null;
  poe: boolean;
  technology: Technology | null;
  capacityKg: number | null;
  gateType: GateType | null;
};

type PartialAttributes = Omit<
  DetectedAttributes,
  | "brandIds"
  | "brandLabels"
  | "excludedBrandIds"
  | "excludedBrandLabels"
  | "currentKind"
  | "currentAlarmDevice"
> & {
  brandNames: string[];
};

function emptyPartial(): PartialAttributes {
  return {
    brandNames: [],
    resolutionMp: null,
    colorNight: false,
    audio: false,
    autoTracking: false,
    solar: false,
    batteryPowered: false,
    powerBackup: false,
    bulkCable: false,
    storageDevice: false,
    powerDevice: false,
    networkDevice: false,
    biometric: false,
    accessKind: null,
    photocell: false,
    offlineCapable: false,
    demandingScenario: false,
    format: null,
    kind: null,
    alarmDevice: null,
    channels: null,
    kitDisk: null,
    cameraCountAmbiguous: false,
    ports: null,
    poe: false,
    technology: null,
    capacityKg: null,
    gateType: null,
  };
}

/**
 * Vocabulario del oficio para automatización de accesos: el cliente dice
 * «motor» y «portón», pero el catálogo (CAME y otros) nombra los mismos
 * productos «operador», «automatismo» o «motorreductor», y distingue
 * corredera/deslizante frente a batiente/abatible. Sin esta expansión la
 * familia entera quedaba invisible para el chat.
 */
const GATE_KIND_RE =
  /\bmotor(?:es)?\b|motorreductor|operador|automatismo|porton|correder|corrediz|batiente|abatible|deslizante|\bgate\b|\bopener\b|barrera|barrier|torniquete|turnstile|bolardo|bollard|unipark|salva ?plazas/;

/**
 * Familia de videoporteros: el cliente dice «video portero», «frente de
 * calle» o «intercomunicador» y el catálogo los agrupa como
 * «Intercomunicadores» / «Videoporteros» (estaciones de puerta, estaciones
 * interiores/monitores y kits de intercomunicación). Sin esta familia, una
 * consulta de videoporteros caía al respaldo por palabras clave y pegaba
 * tarjetas de cualquier otra familia de la misma marca.
 */
const INTERCOM_KIND_RE =
  /video ?portero|videoportero|intercomunicador|intercom|frente de calle|door ?station|door ?phone|doorbell|\btimbre\b|\bportero\b|estacion de puerta|estacion interior|indoor station/;

/** ¿El producto pertenece a la familia de videoporteros/intercomunicación? */
const INTERCOM_PRODUCT_RE =
  /intercom|video ?portero|videoportero|frente de calle|door ?station|door ?phone|doorbell|timbre|estacion de puerta|estacion interior|indoor station|kit de intercom/;

/**
 * Equipo COMPLETO de intercomunicación frente a componente suelto
 * (pasada 2, 2026-12-15): el equipo declara en su nombre el
 * dispositivo mismo (videoportero, timbre, estación, auricular,
 * intercomunicador como sustantivo); el componente declara la
 * pieza (soporte, módulo, marco…) o que se empareja CON el
 * equipo. Los soportes CAME «para emparejarse con un módulo de
 * intercomunicador» pasaban la familia por la mención y lideraban
 * el pedido de un videoportero por precio.
 */
const INTERCOM_DEVICE_RE =
  /video ?portero|videoportero|video doorbell|doorbell|timbre|frente de calle|door ?station|door ?phone|estacion|intercomunicador|intercom|auricular|monitor|kit de intercom/;
const INTERCOM_COMPONENT_RE =
  /soporte|bracket|marco|tapa|cubierta|carcasa|placa|montaje|modulo|module|emparejarse|alimentador/;

/**
 * Familia de ALARMAS y sus dispositivos: el cliente habla el lenguaje
 * del oficio («un contacto de alarma», «un sensor de movimiento», «un
 * detector de humo») pero el catálogo nombra los mismos productos por
 * su línea comercial (DoorProtect, MotionProtect, FireProtect,
 * LeaksProtect…) bajo el tipo único «Alarmas», sin la palabra del
 * cliente en el nombre. Sin esta interpretación, «contacto de alarma
 * Ajax» no detectaba familia alguna, caía al respaldo por palabras
 * clave y el chat negaba productos que sí existen (fallo en vivo del
 * 2026-12-06). Los regex de INTENCIÓN leen el mensaje del cliente; los
 * de PRODUCTO leen el nombre/tipo del registro, donde manda la línea
 * comercial o la designación funcional («Contacto Magnético…»).
 */
const ALARM_DEVICE_INTENT_RES: Record<AlarmDevice, RegExp> = {
  // La última alternativa de door_contact es la DESCRIPCIÓN sin
  // nombre técnico («el que detecta/avisa cuando abren la
  // puerta»): el intérprete la fallaba de forma consistente en
  // esa forma corta y el chat negaba un producto que sí vende
  // (entrenamiento 2026-12-15); la familia descriptiva (verbo de
  // detección + apertura de puerta/ventana) es determinista.
  door_contact:
    /door ?protect|contacto magnetico|contacto de (puerta|ventana|alarma)|contacto para (puerta|ventana)|sensor de apertura|sensores de apertura|sensor magnetico|sensor de (puerta|ventana)|door ?contact|magnetic contact|(detecta|avisa|alerta|detector|sensor|contacto)\w*[^.]{0,30}?(abren|abre|abres|abran)\s+(la\s+|el\s+)?(puerta|ventana|porton)/,
  motion:
    /motion ?protect|sensor de movimiento|detector de movimiento|sensores de movimiento|motion (sensor|detector)|sensor pir|detector pir/,
  smoke:
    /fire ?protect|sensor de humo|detector de humo|sensores de humo|sensor de incendio|detector de incendio|smoke (sensor|detector|alarm)|detector de calor|sensor de calor|monoxido|carbon monoxide|sensor de temperatura|detector de temperatura|temperature (sensor|detector)|heat (sensor|detector)|temperatura(?! de color| de funcionamiento| de operacion| ambiente)/,
  flood:
    /leaks ?protect|sensor de inundacion|detector de inundacion|sensores de inundacion|inundacion|fuga de agua|water leak|leak (sensor|detector)|sensor de agua|detector de agua/,
  siren: /sirenas?|\bsiren\b|home ?siren|street ?siren/,
  glass:
    /glass ?protect|glass ?break|glassbreak|rotura de cristal|detector de cristal|sensor de cristal|detector de vidrio|sensor de vidrio/,
  panic: /boton de panico|panic button|boton de emergencia|botones de emergencia/,
  extender:
    /repetidor|extensor de (senal|señal|rango)|\brex\b|range extender|signal (repeater|extender)|repetidor de (senal|señal)/,
  hub: /\bhub\b|panel de alarma|panel principal|panel de control|central de alarma|centralita|cerebro de la alarma|cerebro del sistema/,
  // «Teclado» a secas no basta (un lector de tarjetas «con teclado»
  // no es el teclado de la alarma): exige la palabra comercial o el
  // contexto de alarma en el mismo mensaje.
  keypad: /keypad|key ?pad|teclado[^.]{0,30}(alarma|alarm|ajax)|(alarma|alarm|ajax)[^.]{0,30}teclado/,
};

const ALARM_DEVICE_PRODUCT_RES: Record<AlarmDevice, RegExp> = {
  door_contact:
    /door ?protect|contacto magnetico|sensor de apertura|sensores de apertura|magnetic contact|door ?contact|sensor magnetico|contacto de puerta|contacto de ventana/,
  motion:
    /motion ?protect|sensor de movimiento|detector de movimiento|sensores de movimiento|motion (sensor|detector)|detector pir|\bpir\b/,
  smoke:
    /fire ?protect|detector de humo|sensor de humo|detectores de humo|detector de incendio|sensor de incendio|detectores de incendio|smoke|detector de calor|monoxido/,
  flood:
    /leaks ?protect|inundacion|fuga de agua|water leak|detector de agua|sensor de agua/,
  siren: /siren|sirena|sirenas/,
  glass:
    /glass ?protect|glass ?break|glassbreak|rotura de cristal|detector de cristal|sensor de cristal|sensores de apertura y cristal/,
  panic: /boton de panico|panic button|boton de emergencia|botones de emergencia|\bbutton\b|doublebutton/,
  extender: /\brex\b|repetidor|range extender|extensor/,
  hub: /\bhub\b|panel de alarma|panel de control|central de alarma/,
  keypad: /keypad|teclado/,
};

/** Cualquier dispositivo de alarma reconocible en el nombre del producto. */
const ALARM_ANY_DEVICE_RE = new RegExp(
  Object.values(ALARM_DEVICE_PRODUCT_RES)
    .map((re) => re.source)
    .join("|"),
);

/** Términos de evidencia (ilike sobre el registro completo) por dispositivo. */
const ALARM_EVIDENCE_TERMS: Record<AlarmDevice, string[]> = {
  door_contact: [
    "doorprotect",
    "door protect",
    "contacto magnético",
    "contacto magnetico",
    "sensor de apertura",
    "magnetic contact",
    "door contact",
  ],
  motion: [
    "motionprotect",
    "motion protect",
    "sensor de movimiento",
    "detector de movimiento",
    "motion sensor",
    "motion detector",
    "detector pir",
    "pir detector",
  ],
  smoke: [
    "fireprotect",
    "fire protect",
    "detector de humo",
    "sensor de humo",
    "smoke detector",
    "detector de incendio",
    "monóxido",
    "monoxido",
  ],
  flood: [
    "leaksprotect",
    "leaks protect",
    "inundación",
    "inundacion",
    "fuga de agua",
    "water leak",
  ],
  siren: ["siren", "sirena"],
  glass: [
    "glassprotect",
    "glass protect",
    "glass break",
    "glassbreak",
    "rotura de cristal",
    "detector de cristal",
  ],
  panic: [
    "botón de pánico",
    "boton de panico",
    "panic button",
    "botón de emergencia",
    "boton de emergencia",
    "button",
    "doublebutton",
  ],
  extender: ["rex", "repetidor", "range extender", "extensor"],
  hub: ["hub", "panel de alarma", "panel de control"],
  keypad: ["keypad", "teclado"],
};

const ALARM_DEVICE_LABELS: Record<AlarmDevice, string> = {
  door_contact:
    "contacto de alarma / sensor de apertura de puerta o ventana (door contact)",
  motion: "sensor de movimiento de alarma (PIR / motion sensor)",
  smoke: "detector de humo / incendio de alarma (smoke detector)",
  flood: "sensor de inundación / fuga de agua (water leak sensor)",
  siren: "sirena de alarma (siren)",
  glass: "detector de rotura de cristal (glass break)",
  panic: "botón de pánico / emergencia (panic button)",
  extender: "repetidor / extensor de señal de alarma (range extender)",
  hub: "panel central / hub de la alarma (alarm hub)",
  keypad: "teclado de la alarma (keypad)",
};

/**
 * Dispositivo de alarma que pide el cliente, si lo nombra. Además de los
 * nombres del oficio y las líneas comerciales, «contacto» a secas con
 * contexto de alarma («un contacto de alarma», «contactos para la
 * alarma») es el sensor de puerta/ventana: así lo llama todo el sector.
 * «Contacto» sin contexto de alarma NO se interpreta (puede ser «¿cómo
 * los contacto?»), y esa ambigüedad se respeta.
 */
function parseAlarmDevice(t: string): AlarmDevice | null {
  for (const device of Object.keys(
    ALARM_DEVICE_INTENT_RES,
  ) as AlarmDevice[]) {
    if (ALARM_DEVICE_INTENT_RES[device].test(t)) return device;
  }
  if (/\bcontactos?\b/.test(t) && /\balarmas?\b|\balarm\b/.test(t)) {
    return "door_contact";
  }
  return null;
}
const GATE_TYPE_RES: Record<GateType, RegExp> = {
  // «correder» a secas: el cliente escribe «corredero» (masculino)
  // y el catálogo «correderas» (femenino); la raíz compartida es
  // la única forma que cubre las dos (con la forma femenina
  // solamente, el pedido «motor para porton corredero» no fijaba
  // tipo alguno y el batiente lideraba: pasada 2, 2026-12-15).
  sliding: /correder|corrediz|deslizante|sliding/,
  swing: /batiente|abatible|swing/,
};

function parseCapacityKg(text: string): number | null {
  const match = text.match(/(\d{2,4})\s*(?:kg|kilos?|kilogramos?)\b/);
  if (!match) return null;
  const value = parseInt(match[1], 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * ¿La mención de tecnología que empieza en el token `start` viene
 * NEGADA? El cliente excluye con «no análoga», «que no sean
 * análogas», «no quiero cámaras análogas», «sin IP», «not analog»:
 * entre la negación y la mención solo caben palabras puente (sea,
 * sean, es, quiero, cámaras, una…); si entre medias hay un verbo de
 * marco («no TENGO cámaras análogas», «no VENDEN análogas») no es
 * una exclusión del atributo sino la forma de la pregunta, y no se
 * lee como negación.
 */
const TECH_NEGATION_STARTERS = new Set(["no", "not", "non", "sin"]);
const TECH_NEGATION_BRIDGE = new Set([
  "sea", "sean", "es", "quiero", "quieres", "quiera",
  "camara", "camaras", "camera", "cameras",
  "una", "un", "unos", "unas", "de", "la", "el", "las", "los",
]);

function techMentionNegated(tokens: string[], start: number): boolean {
  for (let i = start - 1; i >= Math.max(0, start - 5); i--) {
    const tok = tokens[i];
    if (TECH_NEGATION_STARTERS.has(tok)) return true;
    if (!TECH_NEGATION_BRIDGE.has(tok)) return false;
  }
  return false;
}

/**
 * Tecnología de cámara pedida, con la NEGACIÓN leída: «no análoga»
 * pide IP y «no IP» pide análoga. Leer «análoga» sin su negación
 * devolvía exactamente la tecnología contraria a la pedida (fallo
 * en vivo de Jose, 2026-12-06: escribió «5 no análoga» y el chat le
 * volvió a mostrar las análogas). Una mención afirmada manda sobre
 * una negada del mismo texto (el historial pegado trae de todo);
 * entre afirmadas, la análoga conserva la precedencia histórica.
 */
function parseTechnology(t: string): Technology | null {
  const tokens = t.split(/\s+/).filter(Boolean);
  let analogPos = false;
  let analogNeg = false;
  let ipPos = false;
  let ipNeg = false;
  tokens.forEach((tok, i) => {
    if (
      /^analog\w*$/.test(tok) ||
      tok === "turbo" ||
      tok === "turbohd" ||
      tok === "hdtvi" ||
      tok === "tvi" ||
      tok === "coaxial"
    ) {
      if (techMentionNegated(tokens, i)) analogNeg = true;
      else analogPos = true;
    }
    if (tok === "ip") {
      if (techMentionNegated(tokens, i)) ipNeg = true;
      else ipPos = true;
    }
  });
  if (analogPos && !ipPos) return "analog";
  if (ipPos && !analogPos) return "ip";
  if (analogPos && ipPos) return "analog";
  if (analogNeg) return "ip";
  if (ipNeg) return "analog";
  return null;
}

function parseResolutionMp(text: string): number | null {
  const mpMatch = text.match(
    /(\d{1,3}(?:[.,]\d+)?)\s*(?:mp|megapixeles|megapixel|megapixels)\b/,
  );
  if (mpMatch) {
    const value = parseFloat(mpMatch[1].replace(",", "."));
    if (Number.isFinite(value) && value > 0) return Math.round(value);
  }
  if (/\b4k\b/.test(text)) return 8;
  if (/\b8k\b/.test(text)) return 16;
  if (/\b2k\b/.test(text)) return 4;
  if (/\b1080p\b/.test(text)) return 2;
  if (/\b720p\b/.test(text)) return 1;
  return null;
}

/**
 * Número suelto del mensaje que solo puede ser la resolución: el
 * cliente dicta fragmentos («5 no análoga», «la de 5», «quiero la
 * de 8») y el «mp» se pierde por el camino; en contexto de cámaras
 * (familia cámara o tecnología ya establecida en la conversación)
 * ese número ES la resolución pedida. Un número seguido de la
 * unidad que lo define (cámaras, canales, kg, puertos…) no es
 * resolución: es cantidad o capacidad y lo leen sus propios
 * atributos.
 */
const BARE_NUMBER_NEXT_STOP = new Set([
  "camaras", "camera", "cameras", "canales", "channels", "ch",
  "kg", "kilos", "kilogramos", "puertos", "ports", "discos",
  "tb", "gb", "cables", "cable",
]);

function bareNumberMp(message: string): number | null {
  const tokens = scoringText(message)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    if (!/^\d{1,2}$/.test(tokens[i])) continue;
    const value = parseInt(tokens[i], 10);
    if (value < 1 || value > 16) continue;
    const next = tokens[i + 1];
    if (next && BARE_NUMBER_NEXT_STOP.has(next)) continue;
    return value;
  }
  return null;
}

/**
 * CANTIDAD de cámaras pedida en el mensaje (defecto cazado por
 * Jose en vivo, 2026-12-16): «quiero camaras de seguridad para
 * mi casa quiero que sean 6 con cable se red» pide SEIS cámaras
 * y el chat recomendó cámaras sueltas de 6 MP, porque el conteo
 * solo se leía con la familia kit/grabador ya fijada y el número
 * suelto lo reclamaba la resolución. Este detector lee la
 * cantidad como la dice el cliente:
 * - FIRME: el número pegado a su unidad («6 camaras») o tras un
 *   verbo de conteo («que sean 6», «quiero 6», «necesito 6»,
 *   «serian 6») en un mensaje que habla de cámaras.
 * - SUELTA (ambigua): un número sin unidad ni verbo en un
 *   mensaje de cámaras y SIN resolución explícita en el mismo
 *   mensaje («camaras para mi casa, de 6, con cable»): cuenta
 *   como cantidad, pero el turno se marca ambiguo para que el
 *   modelo presente el kit de esa cantidad y pregunte si además
 *   quiere una resolución, sin asumir megapíxeles.
 * Guarda dura: un número seguido de su unidad de resolución
 * («6 mp», «6 megapixeles») NUNCA es cantidad, y un número que
 * ya leyó la capacidad de un disco («disco de 6 tb» lo lee la
 * clase de almacenamiento) tampoco. Recibe el texto ya
 * normalizado por scoringText.
 */
const CAMERA_COUNT_WORDS: Record<string, number> = {
  una: 1,
  uno: 1,
  un: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
};

function detectCameraCount(
  t: string,
): { count: number; ambiguous: boolean } | null {
  if (!/\bcamaras?\b|\bcameras?\b/.test(t)) return null;
  const tokens = t
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const resolutionUnit = (tok: string | undefined): boolean =>
    tok !== undefined &&
    /^(mp|megapixel|megapixeles|megapixels)$/.test(tok);
  // 1) Adyacente: «6 camaras», «6 cámaras».
  const adjacent = t.match(/(\d{1,3})\s*-?\s*(?:camaras|cameras)\b/);
  if (adjacent) {
    const n = parseInt(adjacent[1], 10);
    if (n >= 1 && n <= 128) return { count: n, ambiguous: false };
  }
  // 1b) Adyacente en PALABRA: «seis camaras», «ocho cámaras»
  // (la frase en vivo de Jose del 2026-12-16: «quiero un
  // paquete de seis camaras» — el conteo dictado en palabra no
  // lo leía ningún patrón de dígitos).
  const adjacentWord = t.match(
    /\b(una|uno|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\s+(?:camaras|cameras)\b/,
  );
  if (adjacentWord) {
    const n = CAMERA_COUNT_WORDS[adjacentWord[1]];
    if (n !== undefined && n >= 1 && n <= 128) {
      return { count: n, ambiguous: false };
    }
  }
  // 2) Con verbo de conteo: «que sean 6», «quiero 6»,
  // «necesito 6», «serian 6», «ocupo 6», «busco 6» (también
  // con el número en palabra: «quiero seis»).
  for (let i = 0; i < tokens.length; i++) {
    const isDigit = /^\d{1,3}$/.test(tokens[i]);
    const tokVal = isDigit
      ? parseInt(tokens[i], 10)
      : CAMERA_COUNT_WORDS[tokens[i]];
    if (tokVal === undefined) continue;
    // En palabra, «quiero un/una…» es el artículo, no un conteo:
    // la rama de verbo solo acepta cantidades de 2 en adelante.
    if (!isDigit && tokVal < 2) continue;
    const prev = tokens[i - 1];
    const prevTwo = `${tokens[i - 2] ?? ""} ${prev ?? ""}`.trim();
    const isCountVerb =
      prev !== undefined &&
      /^(sean|quiero|necesito|ocupo|busco|serian|seria|ponme|quiero)$/.test(
        prev,
      ) &&
      prevTwo !== "la de" &&
      prev !== "de";
    if (!isCountVerb) continue;
    if (resolutionUnit(tokens[i + 1])) continue;
    if (tokVal >= 1 && tokVal <= 128) return { count: tokVal, ambiguous: false };
  }
  // 3) Suelto: un número sin unidad en un mensaje de cámaras y
  // sin resolución explícita en el mismo mensaje. «La de 5» NO
  // entra: es la referencia a una cámara ya en contexto (su
  // resolución), no un conteo.
  if (parseResolutionMp(t) !== null) return null;
  for (let i = 0; i < tokens.length; i++) {
    if (!/^\d{1,2}$/.test(tokens[i])) continue;
    const n = parseInt(tokens[i], 10);
    if (n < 1 || n > 32) continue;
    const next = tokens[i + 1];
    if (next && BARE_NUMBER_NEXT_STOP.has(next)) continue;
    if (resolutionUnit(next)) continue;
    const prevTwo = `${tokens[i - 2] ?? ""} ${tokens[i - 1] ?? ""}`.trim();
    if (prevTwo === "la de" || prevTwo === "el de") continue;
    return { count: n, ambiguous: true };
  }
  return null;
}

/**
 * La petición de «sin internet» como CLASE semántica completa
 * (entrenamiento profundo del chat, 2026-12-15). La detección
 * anterior solo cubría la forma adyacente («sin internet», «no
 * necesita internet») y Jose demostró en vivo el hueco: «cámaras
 * que no utilicen internet» y «quiero camaras para un lugar
 * donde no hay internet» NO activaban el atributo, el intérprete
 * rellenaba el significado con tecnología ANÁLOGA y el chat
 * presentaba turrets Turbo HD como «las opciones que cumplen lo
 * que pediste». La clase real es: negación con el verbo de por
 * medio (no utilicen/usen/necesita/tengo/hay/llega internet),
 * ausencia con «sin» y su complemento (sin acceso a internet,
 * sin conexión), la forma telegráfica («no internet»), el
 * coloquialismo del oficio (con chip = con tarjeta SIM) y el
 * token celular suelto (4g/lte). Recibe el texto ya normalizado
 * por scoringText (guiones convertidos en espacios: «wi fi»).
 */
function expressesNoInternet(t: string): boolean {
  // El token suelto «4g»/«lte» en el pedido («camara 4g») ES el
  // pedido de conexión celular. Las fronteras de palabra dejan
  // fuera los SKU («1047g2» no trae un token «4g»).
  if (/\b(4g|lte)\b/.test(t)) return true;
  // Vetos de la negación: la CORRECCIÓN del cliente («no,
  // internet sí tengo») afirma que SÍ hay internet, y la
  // indiferencia («no importa si usan internet») no pide nada:
  // ninguna de las dos es esta petición, aunque traigan el «no»
  // pegado a «internet».
  const negationVeto =
    /\binternet\s+si\s+(tengo|hay|tenemos)\b/.test(t) ||
    /\bsi\s+(tengo|hay|tenemos)\b[^.?!]{0,16}\binternet\b/.test(t) ||
    /\bno\s+importa\b[^.?!]{0,24}\binternet\b/.test(t);
  // «sin» + el servicio o su vía de acceso, con el complemento
  // que el cliente meta en medio («sin acceso a internet»,
  // «sin conexión a internet», «sin conectarse a internet»).
  if (/\bsin\b[^.?!]{0,24}\b(internet|wifi|wi fi|red|conexion)\b/.test(t)) {
    return true;
  }
  if (!negationVeto) {
    // Negación con el verbo de por medio y forma telegráfica:
    // la ventana corta mantiene la negación pegada a su objeto.
    if (/\bno\b[^.?!]{0,24}\b(internet|wifi|wi fi)\b/.test(t)) return true;
    if (/\bwithout\b[^.?!]{0,24}\b(internet|wifi|wi fi)\b/.test(t)) return true;
    if (/\bdoesn'?t\s+(need|use|require)\b[^.?!]{0,16}\binternet\b/.test(t)) {
      return true;
    }
    if (/\bdon'?t\s+(need|use|have)\b[^.?!]{0,16}\binternet\b/.test(t)) {
      return true;
    }
  }
  if (/\boffline\b|\boff grid\b/.test(t)) return true;
  // El chip: en el español del oficio, «cámara con chip» es la
  // cámara con tarjeta SIM, es decir, la celular.
  if (
    /\bcon chip\b|\btarjeta sim\b|\bsim card\b|\bcon sim\b|\bchip sim\b/.test(t)
  ) {
    return true;
  }
  // «Celular» como adjetivo de la cámara o de su conexión/red/
  // señal/cobertura. NO cuenta «ver en mi celular» (mirar el
  // teléfono): ahí «celular» es un sustantivo suelto, no el
  // adjetivo de la conexión.
  if (
    /\bcamaras?\s+celular(es)?\b|\bconexion celular\b|\bred celular\b|\bsenal celular\b|\bcobertura celular\b/.test(
      t,
    )
  ) {
    return true;
  }
  return false;
}

/**
 * «Sin luz» como falta de ENERGÍA ELÉCTRICA (la finca sin
 * servicios, el corte de luz), no como oscuridad: la oscuridad
 * se pide como «de noche» o «visión nocturna», nunca «sin luz»
 * a secas en el español del cliente de esta tienda.
 */
function expressesNoPower(t: string): boolean {
  return (
    /\bsin\s+(luz|electricidad|corriente|energia)\b/.test(t) ||
    /\bse\s+(va|vaya|fue)\s+la\s+luz\b/.test(t) ||
    /\bapagon\b|\bcorte\s+de\s+luz\b|\bno\s+hay\s+luz\b/.test(t)
  );
}

function parseAttributesFromText(text: string): PartialAttributes {
  const t = scoringText(text);
  const attrs = emptyPartial();

  attrs.resolutionMp = parseResolutionMp(t);
  attrs.colorNight =
    /colorvu/.test(t) ||
    /a color/.test(t) ||
    /full color/.test(t) ||
    /smart hybrid light/.test(t) ||
    /color night/.test(t) ||
    /night vision in color/.test(t);
  attrs.audio = /\baudio\b/.test(t) || /microfono/.test(t) || /microphone/.test(t);
  attrs.poe = /\bpoe\b/.test(t);
  // Seguimiento automático de personas/vehículos en PTZ: el cliente lo
  // escribe «auto tracking», «autotracking» o «seguimiento automático» y
  // las fichas lo documentan también como «Smart Tracking» (Hikvision) o
  // «seguimiento inteligente».
  attrs.autoTracking =
    /auto ?tracking/.test(t) ||
    /autotracking/.test(t) ||
    /seguimiento automatico/.test(t) ||
    /smart tracking/.test(t) ||
    /seguimiento inteligente/.test(t);

  // Energía solar: el cliente la nombra tal cual («con panel
  // solar», «que funcione con el sol») y la ficha la documenta con
  // la misma palabra; sin atributo determinista, la cámara solar
  // real dependía de que el intérprete emitiera el concepto exacto
  // y la respuesta salía con cámaras genéricas.
  attrs.solar = /\bsolar\b/.test(t) || /panel solar|solar panel/.test(t);
  attrs.batteryPowered =
    /con bateria|a bateria|bateria recargable|battery powered|funcione con bateria/.test(
      t,
    );
  // Respaldo de energía: «un ups», «batería de respaldo pa que no
  // se apague el grabador». El UPS real (OCB-BKR3000UPS) se quedaba
  // fuera porque ninguna familia determinista lo nombraba y el
  // intérprete lo clasificaba como tema de energía, no de producto.
  attrs.powerBackup =
    /\bups\b/.test(t) ||
    /bateria de respaldo|respaldo de energia|battery backup|fuente ininterrumpida|alimentacion ininterrumpida|no se apague/.test(
      t,
    );
  // Cable de red a granel: «por rollo», «por bobina», «solo por
  // pedazos». Los rollos reales documentan su formato en la ficha
  // (305 m, 1000 ft, plenum), nunca con la palabra del cliente.
  attrs.bulkCable =
    /\bcables?\b/.test(t) &&
    /rollo|bobina|carrete|granel|por pedazos|bulk/.test(t);

  // Disco duro como SUSTANTIVO del pedido: «disco duro de 4tb»,
  // «un disco pa el grabador». Sin clase propia, la única familia
  // legible del mensaje era «grabador» y la búsqueda devolvía
  // grabadores por un disco (fallo en vivo 2026-12-06). El «disco
  // de freno» de CAME no entra: exige «duro», «hard drive», la
  // capacidad en TB junto a «disco» o la marca de la línea
  // (Purple/SkyHawk).
  attrs.storageDevice =
    /\bdiscos?\s+duros?\b|\bhard\s+drives?\b|\bhdd\b|purple|skyhawk/.test(t) ||
    (/\bdiscos?\b/.test(t) && /\d+\s?tb\b|terabytes?\b/.test(t));
  // Fuente de poder / transformador como sustantivo: «fuente de
  // 12v pa las camaras» devolvía una cámara porque «camaras» era
  // la única familia legible. La palabra «fuente» A SECAS también
  // es la clase: en esta tienda el cliente que dice «una fuente pa
  // las camaras» pide una fuente de poder, y sin la clase el
  // pedido caía a conceptos y ganaba cualquier registro que
  // mencionara una fuente de paso (el teclado OCB-DS-1005KI, cuyo
  // nombre mal puesto dice «Fuente de poder», salía recomendado
  // como si fuera una: fallo señalado por Jose el 2026-12-12).
  attrs.powerDevice =
    /fuente de poder|fuente de alimentacion|\bfuente\b|power supply|power source|transformador|transformer/.test(
      t,
    );
  // Equipo de red como sustantivo, con la falta de ortografía
  // habitual del cliente («swich»): sin clase, la mención de
  // propósito («pa conectar camaras») secuestraba la familia.
  attrs.networkDevice =
    /swich|switch|router|access point|punto de acceso|patch panel/.test(t);
  // Acceso biométrico: la huella/facial como requisito del
  // dispositivo («cerradura con huella»): las terminales existen
  // en el catálogo y su nombre lo declara.
  attrs.biometric = /huella|fingerprint|biometrico|facial/.test(t);
  // Automatización de acceso que no es motor de portón: cada
  // dispositivo con su clase (ver accessKind). El orden importa:
  // el panel y el brazo nombran la barrera de complemento («panel
  // de control para barrera», «brazo para barrera») y son el
  // pedido solo cuando el cliente los nombra como sujeto; la
  // barrera a secas es el operador completo. Y el brazo/pluma con
  // destino de paso («brazo para la entrada del parqueo», sin la
  // palabra barrera) pide la barrera entera, no la pieza suelta:
  // así lo nombra el cliente que quiere controlar la entrada.
  attrs.accessKind = /unipark|salva ?plazas|reservar (una )?plazas?|parking (lock|saver)/.test(t)
    ? "parking-saver"
    : /torniquete|turnstile/.test(t)
      ? "turnstile"
      : /bolardo|bollard/.test(t)
        ? "bollard"
        : /(panel|tarjeta|placa|cuadro) de (control|mando)\b[^.?!]{0,40}\b(barrera|barrier)\b|\b(barrera|barrier)\b[^.?!]{0,40}\b(panel|tarjeta|placa|cuadro) de (control|mando)\b/.test(
              t,
            )
          ? "barrier-panel"
          : /\b(brazo|pluma|boom|arm)\b[^.?!]{0,30}\b(para|de|for|of)\b[^.?!]{0,24}\b(barrera|barrier|gard)\b|repuesto de (brazo|pluma)/.test(
                t,
              )
            ? "barrier-arm"
            : /\bbarrera|barrier|boom (gate|barrier)|gate arm/.test(t) ||
                (/\b(brazo|pluma)\b/.test(t) &&
                  /entrada|parqueo|estacionamiento|parking|condominio|negocio|carros?|vehiculos?|acceso vehicular/.test(
                    t,
                  ))
              ? "barrier"
              : null;
  // Fotocelda: el accesorio nombrado del portón.
  attrs.photocell = /fotocelda|photocell/.test(t);
  // Funciona SIN internet: la CLASE completa de la petición
  // (expressesNoInternet), no una frase. La validación contra el
  // registro (scoreRow) exige la conexión celular documentada
  // (4G/LTE): es el único «sin internet» real del catálogo.
  attrs.offlineCapable = expressesNoInternet(t);
  // Sin red eléctrica en el mismo texto («off grid», «sin luz
  // ni internet»): la respuesta del catálogo es la cámara solar
  // con batería, y solar/batería se piden como atributos duros
  // desde ya. El «sin luz» que llega en un turno POSTERIOR se
  // resuelve en detectAttributes con el contexto heredado.
  if (/\boff grid\b/.test(t)) {
    attrs.solar = true;
    attrs.batteryPowered = true;
  }
  if (expressesNoPower(t) && attrs.offlineCapable) {
    attrs.solar = true;
    attrs.batteryPowered = true;
  }
  // «Que grabe aunque se vaya la luz» en un lugar CON servicio
  // eléctrico (entrenamiento 2026-12-15): no es la finca sin red
  // de arriba, es el CORTE de luz, y lo que lo resuelve es el
  // respaldo de energía (UPS). Sin atributo determinista, el
  // pedido caía a la palabra «luz» y el chat recomendaba una
  // cámara ColorVu («graba en color con poca luz») como si eso
  // respondiera a un apagón.
  if (expressesNoPower(t) && !attrs.offlineCapable) {
    attrs.powerBackup = true;
  }
  // Escenario exigente: un ÁREA de trabajo nombrada (parqueo,
  // bodega, patio, finca, terreno…) junto a escala o noche. Solo
  // reordena la recomendación de cámaras; no filtra nada.
  attrs.demandingScenario =
    /parqueo|parking|estacionamiento|bodega|warehouse|almacen|patio|finca|terreno|\blote\b|rancho|nave industrial|gasolinera|plaza comercial/.test(
      t,
    ) &&
    /grande|\bgrand\b|amplio|extenso|\blarge\b|\bbig\b|de noche|por la noche|\bnoche\b|\bnight\b|oscur\w*|\bdark\b|lejos|larga distancia|long range/.test(
      t,
    );

  // Tecnología: «la quiero IP» frente a análoga/Turbo HD, CON la
  // negación leída («no análoga» = IP, «no IP» = análoga). El token
  // suelto «ip» no choca con «ip67» (es otro token) ni con «equipo».
  attrs.technology = parseTechnology(t);

  if (/\bptz\b/.test(t) || /speed dome/.test(t)) attrs.format = "ptz";
  else if (/\bbullet\b/.test(t) || /\bbala\b/.test(t)) attrs.format = "bullet";
  else if (/\bturret\b/.test(t) || /\btorreta\b/.test(t)) attrs.format = "turret";
  else if (/\bdomo\b/.test(t) || /\bdome\b/.test(t)) attrs.format = "dome";

  attrs.alarmDevice = parseAlarmDevice(t);

  if (INTERCOM_KIND_RE.test(t)) {
    // Videoporteros antes que portones: «video portero» no es un motor de
    // portón aunque comparta la raíz «port-».
    attrs.kind = "intercom";
  } else if (GATE_KIND_RE.test(t) || attrs.accessKind) {
    // Familia portones primero: «motor para portón» no debe caer en las
    // ramas de video aunque el historial venga hablando de cámaras.
    attrs.kind = "gate";
    if (!attrs.accessKind) {
      if (GATE_TYPE_RES.sliding.test(t)) attrs.gateType = "sliding";
      else if (GATE_TYPE_RES.swing.test(t)) attrs.gateType = "swing";
      attrs.capacityKg = parseCapacityKg(t);
    }
  } else if (attrs.alarmDevice) {
    // Un dispositivo de alarma nombrado (contacto, PIR, humo…) manda la
    // familia: no es una cámara ni un kit aunque el historial venga de
    // otro tema.
    attrs.kind = "alarm";
  } else if (/\bkit\b/.test(t) || /sistema de camaras/.test(t) || /paquete de camaras/.test(t)) {
    attrs.kind = "kit";
  } else if (/\bnvr\b/.test(t)) {
    attrs.kind = "nvr";
  } else if (/\bdvr\b/.test(t) || /\bxvr\b/.test(t)) {
    attrs.kind = "dvr";
  } else if (/\bcamara/.test(t) || /\bcamera/.test(t)) {
    attrs.kind = "camera";
  }

  // «Quiero una alarma Ajax» sin dispositivo nombrado: la familia es
  // alarmas (hubs, sensores, teclados de esa marca), no el respaldo por
  // palabras clave. Va tras la rama de cámara para que «cámara con
  // alarma» siga siendo una cámara.
  if (!attrs.kind && /\balarmas?\b|\balarm system|sistema de alarma/.test(t)) {
    attrs.kind = "alarm";
  }

  // El dron NO es una cámara de vigilancia: en «venden drones con
  // camara?» el sujeto es el dron (la tienda no vende drones) y la
  // «camara» es SU atributo. Con el pool de evidencia de la familia
  // cámaras, esa mención subordinada devolvía cámaras de
  // vigilancia por un producto que no existe en el catálogo
  // (regresión detectada por la batería de 78, 2026-12-12): la
  // respuesta honesta vuelve a ser el cero por conceptos.
  if (attrs.kind === "camera" && /\bdron(es)?\b|\bdrones?\b/.test(t)) {
    attrs.kind = null;
  }

  // La clase-sustantivo manda sobre la mención de propósito: en
  // «fuente de poder pa las camaras» la familia cámara salió de la
  // mención de propósito, no del producto pedido; si se queda, el
  // filtro de familia expulsa del pool a todas las fuentes. El
  // disco y la fuente se buscan por su clase, sin familia. El
  // respaldo (UPS) igual: ninguna cámara ES un UPS, así que «ups
  // pa que no se apague el sistema de camaras» pide el UPS y la
  // familia cámara solo expulsaba al UPS real del pool dejando
  // kits de alarma como «respaldo verificado».
  // La misma regla contra la familia GRABADOR cuando la clase es
  // el SUJETO del pedido y el grabador solo va de complemento:
  // «un disco de 4tb pa ese nvr» pide EL DISCO (el «nvr» fijaba la
  // familia y la búsqueda devolvía grabadores de 4 canales: fallo
  // en vivo del 2026-12-12). La clase es sujeto si se nombra ANTES
  // que el grabador o si el grabador va precedido de complemento
  // («pa ese nvr», «para el grabador»).
  const classSubjectOverRecorder = (() => {
    if (!attrs.storageDevice && !attrs.powerDevice && !attrs.networkDevice) {
      return false;
    }
    if (attrs.kind !== "nvr" && attrs.kind !== "dvr") return false;
    const classRe = attrs.storageDevice
      ? /\bdisco\b|hard drive|\bhdd\b/
      : attrs.powerDevice
        ? /\bfuente\b|power supply|transformador|transformer/
        : /swich|switch|router|access point/;
    const cm = t.match(classRe);
    if (!cm || cm.index === undefined) return false;
    const fm = t.match(/\bnvr\b|\bdvr\b|\bxvr\b|grabador|recorder/);
    if (!fm || fm.index === undefined) return true;
    if (cm.index < fm.index) return true;
    const before = t.slice(Math.max(0, fm.index - 16), fm.index);
    return /(pa|para|del|al)\s+(ese|esa|este|esta|el|la)?\s*$/.test(before);
  })();

  if (
    (attrs.storageDevice ||
      attrs.powerDevice ||
      attrs.networkDevice ||
      attrs.powerBackup) &&
    (attrs.kind === "camera" ||
      classSubjectOverRecorder ||
      // «Sistema de camaras» también cae en la rama kit sin la
      // palabra «kit»: ese «kit» es el sistema protegido, no el
      // producto. Con la palabra «kit» explícita manda el kit.
      (attrs.powerBackup &&
        attrs.kind === "kit" &&
        !/\bkit\b/.test(t)))
  ) {
    attrs.kind = null;
    attrs.classSubject = true;
  }

  // PUERTOS de un equipo de red («switch poe de 8 puertos»): el
  // conteo se lee con su unidad, como los canales del grabador.
  // Sin lectura propia, el pedido de 8 puertos no se validaba y
  // un switch de 4 salía como verificado (pasada 2, 2026-12-15).
  if (attrs.networkDevice) {
    const portsMatch = t.match(/(\d{1,2})\s*-?\s*(?:puertos?|ports?)\b/);
    if (portsMatch) {
      const v = parseInt(portsMatch[1], 10);
      if (v >= 2 && v <= 48) attrs.ports = v;
    }
  }

  // CAPACIDAD SUELTA COMO ÚNICO PRODUCTO DEL MENSAJE («de 6tb
  // tienen?» tras hablar del disco del grabador): una capacidad
  // en TB/GB sin ningún otro sustantivo de producto ES una
  // pregunta por el disco. La lectura de la clase exigía la
  // palabra «disco» en el mismo mensaje, así que el seguimiento
  // corto perdía la clase del hilo y caía a la familia heredada
  // (cámaras baratas «que cumplen lo que pediste» por un disco
  // de 6 TB: pasada 2, 2026-12-15, hilo H5). La regla solo entra
  // sin familia ni dispositivo en el mensaje: con familia
  // explícita («kit con disco de 6tb») mandan las vías de
  // siempre.
  if (
    !attrs.storageDevice &&
    attrs.kind === null &&
    !attrs.alarmDevice &&
    !attrs.networkDevice &&
    !attrs.powerDevice &&
    /\d+\s?(?:tb|gb)\b|terabytes?|gigabytes?/.test(t)
  ) {
    attrs.storageDevice = true;
  }

  // CANTIDAD DE CÁMARAS COMO SISTEMA (defecto cazado por Jose
  // en vivo, 2026-12-16): cuando el cliente pide N cámaras para
  // su casa o negocio, pide el SISTEMA de N cámaras, no N
  // cámaras sueltas ni una resolución de N megapíxeles. La
  // cantidad manda: la familia cámara se promueve a kit con
  // channels = N y la maquinaria de kits de abajo devuelve el
  // kit exacto de esa cantidad como recomendación principal.
  // Guardas: si el mensaje nombra el grabador («servidor»,
  // «grabador», NVR/DVR), el conteo es de ESE producto y lo leen
  // las vías de siempre, sin promoción; y las clases-sustantivo
  // (disco, fuente, red, respaldo) ya anularon la familia arriba
  // si eran el sujeto, así que aquí la familia cámara es el
  // pedido mismo.
  const cameraCount = detectCameraCount(t);
  if (
    cameraCount &&
    cameraCount.count >= 2 &&
    attrs.kind === "camera" &&
    !/\bgrabador|servidor|\bserver\b|\bnvr\b|\bdvr\b|\bxvr\b|recorder/.test(t)
  ) {
    attrs.kind = "kit";
    attrs.channels = cameraCount.count;
    attrs.cameraCountAmbiguous = cameraCount.ambiguous;
  }

  const channelsMatch = t.match(
    /(\d{1,3})\s*-?\s*(?:camaras|canales|channels?|ch)\b/,
  );
  if (
    channelsMatch &&
    (attrs.kind === "kit" ||
      attrs.kind === "nvr" ||
      attrs.kind === "dvr" ||
      attrs.kind === "recorder")
  ) {
    attrs.channels = parseInt(channelsMatch[1], 10);
  }

  // Disco de la configuración del kit: «sin disco», «con disco de
  // 4tb», «disco duro de 2 tb». Se normaliza al valor que usan las
  // variantes («2TB» / «No Hard Drive») para poder fijar el precio
  // de la configuración EXACTA que el cliente pidió (defecto
  // 2026-12-17). Solo se lee cuando el texto habla de disco o de un
  // kit: un «4tb» suelto de otro tema no configura ningún kit.
  if (/\bsin disco|sin disco duro|no hard drive|without (a )?hard drive/.test(t)) {
    attrs.kitDisk = "No Hard Drive";
  } else {
    const diskMatch =
      t.match(/(?:disco|hdd|hard drive)[^.?!]{0,24}?(\d{1,2})\s?tb\b/) ??
      t.match(/(\d{1,2})\s?tb\b[^.?!]{0,24}?(?:disco|hdd|hard drive)/) ??
      (/\bkit\b|camaras|cameras/.test(t)
        ? t.match(/(\d{1,2})\s?tb\b/)
        : null);
    if (diskMatch) attrs.kitDisk = `${parseInt(diskMatch[1], 10)}TB`;
  }

  // CORRECCIÓN DE CANTIDAD: el cliente corrige a mitad de
  // conversación («no, perdón, eran 6 no 8», «mejor 6», «make it
  // 6») y el dato corregido manda sobre el primero que se dijo.
  // Sin esto, el historial mezclaba el 8 original con el 6
  // corregido y la lectura literal se quedaba con el PRIMER
  // número: la corrección se perdía en los turnos siguientes
  // (visto en vivo el 2026-12-12: corregido a 6 en el turno 2, el
  // turno 3 volvió a kits de 8). Se busca la ÚLTIMA corrección
  // explícita del texto, solo con contexto de canales/cámaras.
  if (
    attrs.kind === "kit" ||
    attrs.kind === "nvr" ||
    attrs.kind === "dvr" ||
    attrs.kind === "recorder" ||
    attrs.kind === "camera"
  ) {
    const correctionRes = [
      /\beran\s+(\d{1,3})\b/g,
      /(\d{1,3})\s+no\s+(\d{1,3})\b/g,
      /\bmejor\s+(\d{1,3})\b/g,
      /\bal final\s+(\d{1,3})\b/g,
      /(\d{1,3})\s+not\s+(\d{1,3})\b/g,
      /\bmake it\s+(\d{1,3})\b/g,
      /\bactually\s+(\d{1,3})\b/g,
    ];
    let corrected: number | null = null;
    for (const re of correctionRes) {
      for (const m of t.matchAll(re)) {
        const n = parseInt(m[1], 10);
        if (n >= 1 && n <= 128) corrected = n;
      }
    }
    if (corrected !== null) attrs.channels = corrected;
  }

  return attrs;
}

/** Marcas vivas de la tienda, con caché corta en memoria. */
type BrandRow = { id: string; name: string; name_en: string | null };
let brandsCache: { at: number; rows: BrandRow[] } | null = null;
const BRANDS_CACHE_MS = 10 * 60 * 1000;

async function listStoreBrands(): Promise<BrandRow[]> {
  if (brandsCache && Date.now() - brandsCache.at < BRANDS_CACHE_MS) {
    return brandsCache.rows;
  }
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("brands")
    .select("id, name, name_en")
    .limit(200);
  if (error) throw error;
  const rows = (data ?? []) as BrandRow[];
  brandsCache = { at: Date.now(), rows };
  return rows;
}

/**
 * Alias del oficio con los que el cliente nombra una marca sin escribir
 * su nombre completo: «UNV» es como todo el sector llama a Uniview (es
 * el logo de la propia marca). Clave: alias normalizado; valor: nombre
 * normalizado de la marca.
 */
const BRAND_ALIASES: Record<string, string> = {
  unv: "uniview",
};

/** Primeras palabras de marca demasiado genéricas para valer solas. */
const BRAND_FIRST_TOKEN_STOPLIST = new Set(["system", "fire"]);

/** Frases (en tokens) con las que un texto puede mencionar una marca. */
function brandPhrases(brand: BrandRow): string[][] {
  const phrases: string[][] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const tokens = scoringText(raw)
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return;
    const key = tokens.join(" ");
    if (!seen.has(key)) {
      seen.add(key);
      phrases.push(tokens);
    }
  };
  push(brand.name);
  if (brand.name_en) push(brand.name_en);
  // La primera palabra de un nombre compuesto también nombra la marca en
  // el habla del cliente («Ajax» por Ajax Sys), salvo que sea genérica.
  for (const name of [brand.name, brand.name_en ?? ""]) {
    const first = scoringText(name)
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean)[0];
    if (first && first.length >= 4 && !BRAND_FIRST_TOKEN_STOPLIST.has(first)) {
      push(first);
    }
  }
  // Alias que apuntan a esta marca.
  const names = [brand.name, brand.name_en ?? ""].map((n) => scoringText(n));
  for (const [alias, target] of Object.entries(BRAND_ALIASES)) {
    if (names.includes(target)) push(alias);
  }
  return phrases;
}

/**
 * ¿La mención de marca que empieza en el token `start` viene negada?
 * El cliente excluye con «que no sea X», «no quiero X», «sin X»,
 * «menos/excepto X» y en inglés «not X», «no X», «anything but X»; el
 * dictado además deforma («q no se sea» por «que no sea»), así que la
 * negación se busca en una ventana de tokens previos, no en la frase
 * exacta.
 */
function mentionIsNegated(tokens: string[], start: number): boolean {
  const before = tokens.slice(Math.max(0, start - 5), start);
  if (before.length === 0) return false;
  const last = before[before.length - 1];
  // Pegados a la marca: «no hikvision», «not hikvision», «anything but X».
  if (last === "no" || last === "not" || last === "but") return true;
  // «sin / menos / excepto / except» a 1-2 tokens de la marca.
  if (
    before
      .slice(-2)
      .some((w) => ["sin", "menos", "excepto", "except"].includes(w))
  ) {
    return true;
  }
  // «no … sea/quiero» dentro de la ventana («que no sea», «q no se sea»,
  // «no quiero», «que no quiero»).
  const noIdx = before.lastIndexOf("no");
  if (noIdx >= 0) {
    const after = before.slice(noIdx + 1);
    if (after.some((w) => w === "sea" || w === "quiero" || w === "quieras")) {
      return true;
    }
  }
  return false;
}

type BrandMentions = {
  positive: { ids: string[]; labels: string[] };
  excluded: { ids: string[]; labels: string[] };
};

/**
 * Menciones de marca en un texto, separadas en pedidas y EXCLUIDAS. Una
 * marca mencionada bajo negación («que no sea Hikvision») es un filtro
 * duro negativo, nunca una marca pedida: leerla como positiva fue lo que
 * devolvió productos Hikvision a quien pidió justamente lo contrario.
 * Si una marca aparece negada y también afirmada, manda la negación.
 */
function detectBrandMentions(text: string, brands: BrandRow[]): BrandMentions {
  const tokens = scoringText(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const positive: BrandMentions["positive"] = { ids: [], labels: [] };
  const excluded: BrandMentions["excluded"] = { ids: [], labels: [] };
  for (const brand of brands) {
    let mentioned = false;
    let negated = false;
    for (const phrase of brandPhrases(brand)) {
      for (let i = 0; i + phrase.length <= tokens.length; i++) {
        if (!phrase.every((tok, j) => tokens[i + j] === tok)) continue;
        mentioned = true;
        if (mentionIsNegated(tokens, i)) negated = true;
      }
    }
    if (!mentioned) continue;
    if (negated) {
      excluded.ids.push(brand.id);
      excluded.labels.push(brand.name);
    } else {
      positive.ids.push(brand.id);
      positive.labels.push(brand.name);
    }
  }
  return { positive, excluded };
}

async function detectAttributes(
  message: string,
  historyTexts: string[],
): Promise<DetectedAttributes | null> {
  const current = parseAttributesFromText(message);
  const fromHistory = parseAttributesFromText(historyTexts.join(" \n "));

  // Si el mensaje actual abre un tema nuevo (pide explícitamente una
  // familia: portones, un kit, un grabador…), los atributos del historial
  // pertenecen al tema anterior y NO se heredan: heredarlos fue lo que
  // hizo que «un motor para portón» se buscara como si fuera una cámara.
  // Sin familia explícita en el mensaje, el historial rellena lo que
  // falta (seguimientos tipo «la quiero IP», «¿y la más barata?»).
  // La clase-sustantivo como sujeto («un disco de 4tb pa ese
  // nvr») también abre tema nuevo: sin reinicio, la tecnología IP
  // heredada del grabador quedaba como requisito del disco y
  // ningún disco la «cumple» (no consta), así que la validación
  // dura fallaba entera y la guarda de clase-sustantivo devolvía
  // cero habiendo discos (en vivo, 2026-12-12).
  const topicReset = current.kind !== null || current.classSubject === true;
  const merged: PartialAttributes = topicReset
    ? { ...current, brandNames: [] }
    : {
        brandNames: [],
        resolutionMp: current.resolutionMp ?? fromHistory.resolutionMp,
        colorNight: current.colorNight || fromHistory.colorNight,
        audio: current.audio || fromHistory.audio,
        autoTracking: current.autoTracking || fromHistory.autoTracking,
        solar: current.solar || fromHistory.solar,
        batteryPowered: current.batteryPowered || fromHistory.batteryPowered,
        powerBackup: current.powerBackup || fromHistory.powerBackup,
        bulkCable: current.bulkCable || fromHistory.bulkCable,
        storageDevice: current.storageDevice || fromHistory.storageDevice,
        powerDevice: current.powerDevice || fromHistory.powerDevice,
        networkDevice: current.networkDevice || fromHistory.networkDevice,
        biometric: current.biometric || fromHistory.biometric,
        accessKind: current.accessKind ?? fromHistory.accessKind,
        photocell: current.photocell || fromHistory.photocell,
        offlineCapable: current.offlineCapable || fromHistory.offlineCapable,
        demandingScenario:
          current.demandingScenario || fromHistory.demandingScenario,
        format: current.format ?? fromHistory.format,
        // Si la clase-sustantivo del mensaje anuló la familia
        // («un disco pa ese nvr»), la familia del historial NO se
        // hereda: resucitaba y la búsqueda volvía al grabador.
        kind: current.classSubject
          ? null
          : (current.kind ?? fromHistory.kind),
        alarmDevice: current.alarmDevice ?? fromHistory.alarmDevice,
        channels: current.channels ?? fromHistory.channels,
        kitDisk: current.kitDisk ?? fromHistory.kitDisk,
        // La ambigüedad cantidad/resolución es del turno ACTUAL:
        // no se hereda de turnos anteriores.
        cameraCountAmbiguous: current.cameraCountAmbiguous,
        ports: current.ports ?? fromHistory.ports,
        poe: current.poe || fromHistory.poe,
        technology: current.technology ?? fromHistory.technology,
        capacityKg: current.capacityKg ?? fromHistory.capacityKg,
        gateType: current.gateType ?? fromHistory.gateType,
      };

  // «Sin luz» en un hilo que ya es «sin internet» (entrenamiento
  // 2026-12-15): el cliente suma la segunda carencia («¿y sin
  // luz?» tras pedir las 4G) y la respuesta pasa a ser la cámara
  // SOLAR con batería, que es la que el catálogo documenta para
  // operar sin red eléctrica. Sin el contexto sin-internet, el
  // «sin luz» suelto NO fuerza solar: en una casa con servicio
  // puede ser el corte de luz (respaldo, vía interpretación) o
  // una pregunta por la visión nocturna.
  if (
    merged.offlineCapable &&
    !merged.solar &&
    expressesNoPower(scoringText(message))
  ) {
    merged.solar = true;
    merged.batteryPowered = true;
  }

  // Fragmento que solo trae atributos («5 no análoga», «5 mp
  // análoga», «y en negro?»): es el REFINAMIENTO de la búsqueda del
  // turno anterior, no una consulta nueva. La familia y la marca
  // vienen heredadas de la conversación (merge de arriba) y los
  // atributos del fragmento se aplican encima, con el número suelto
  // leído como megapíxeles cuando la conversación es de cámaras:
  // sin esto, «5 no análoga» no detectaba ni la resolución ni la
  // tecnología y el chat repetía las análogas del turno anterior
  // (fallo en vivo de Jose, 2026-12-06).
  if (
    merged.resolutionMp === null &&
    (merged.kind === "camera" || merged.technology !== null)
  ) {
    const bare = bareNumberMp(message);
    // Un número ya reclamado como CANTIDAD de cámaras por el
    // detector determinista NUNCA se lee como resolución: era el
    // segundo camino por el que el «que sean 6» de Jose terminaba
    // como 6 MP con la familia ya promovida a kit (defecto
    // 2026-12-16).
    const claimed = detectCameraCount(scoringText(message));
    if (bare !== null && !(claimed && claimed.count === bare)) {
      merged.resolutionMp = bare;
    }
  }

  let brandIds: string[] = [];
  let brandLabels: string[] = [];
  let excludedBrandIds: string[] = [];
  let excludedBrandLabels: string[] = [];
  try {
    const brands = await listStoreBrands();
    const inCurrent = detectBrandMentions(message, brands);
    const inHistory = detectBrandMentions(historyTexts.join(" "), brands);
    // Con cambio de tema, la marca también se reinicia: heredar la marca
    // del tema anterior (Hikvision tras hablar de cámaras) acotaba la
    // evidencia de portones a una marca que no vende portones y dejaba
    // la búsqueda nueva sin ningún candidato.
    const picked =
      topicReset || inCurrent.positive.ids.length > 0
        ? inCurrent.positive
        : inHistory.positive;
    // Las exclusiones se heredan como los demás atributos mientras no
    // cambie el tema: «que no sea Hikvision» sigue vigente cuando el
    // cliente corrige o precisa en el turno siguiente.
    const excludedPicked = topicReset
      ? inCurrent.excluded
      : {
          ids: [...new Set([...inCurrent.excluded.ids, ...inHistory.excluded.ids])],
          labels: [
            ...new Set([
              ...inCurrent.excluded.labels,
              ...inHistory.excluded.labels,
            ]),
          ],
        };
    excludedBrandIds = excludedPicked.ids;
    excludedBrandLabels = excludedPicked.labels;
    // Una marca excluida jamás puede quedar como pedida.
    brandIds = picked.ids.filter((id) => !excludedBrandIds.includes(id));
    brandLabels = picked.labels.filter(
      (_, idx) => !excludedBrandIds.includes(picked.ids[idx]),
    );
  } catch (error) {
    console.error("[chat] fallo cargando marcas para atributos:", error);
  }

  const hasAny =
    brandIds.length > 0 ||
    excludedBrandIds.length > 0 ||
    merged.resolutionMp !== null ||
    merged.colorNight ||
    merged.audio ||
    merged.autoTracking ||
    merged.solar ||
    merged.batteryPowered ||
    merged.powerBackup ||
    merged.bulkCable ||
    merged.storageDevice ||
    merged.powerDevice ||
    merged.networkDevice ||
    merged.biometric ||
    merged.accessKind !== null ||
    merged.photocell ||
    merged.offlineCapable ||
    merged.demandingScenario ||
    merged.format !== null ||
    merged.kind !== null ||
    merged.alarmDevice !== null ||
    merged.channels !== null ||
    merged.ports !== null ||
    merged.poe ||
    merged.technology !== null ||
    merged.capacityKg !== null ||
    merged.gateType !== null;
  if (!hasAny) return null;

  return {
    ...merged,
    brandIds,
    brandLabels,
    excludedBrandIds,
    excludedBrandLabels,
    currentKind: current.kind,
    currentAlarmDevice: current.alarmDevice,
  };
}

/* ------------------------------------------------------------------ */
/* Fusión interpretación → atributos (reestructura 2026-12-06)         */
/* ------------------------------------------------------------------ */

/**
 * ¿La familia determinista del mensaje ACTUAL es FUERTE? Lo es cuando
 * el cliente usó el nombre técnico o inequívoco del producto (un
 * dispositivo de alarma nombrado, videoportero, portón, kit, NVR,
 * DVR): esa detección es literal y manda. Es DÉBIL cuando salió de
 * una palabra genérica («camaras» a secas, que puede ser el
 * propósito y no el producto — «un servidor para 4 camaras» — o
 * «alarma» sin dispositivo): ahí el significado interpretado manda.
 */
function currentKindIsStrong(current: PartialAttributes): boolean {
  if (!current.kind) return false;
  if (current.kind === "camera") return false;
  if (current.kind === "alarm" && !current.alarmDevice) return false;
  return true;
}

const STRUCTURED_FAMILY_TO_KIND: Record<string, ProductKind | null> = {
  camera: "camera",
  recorder_dvr: "dvr",
  recorder_nvr: "nvr",
  recorder: "recorder",
  kit: "kit",
  alarm: "alarm",
  gate: "gate",
  intercom: "intercom",
  access: null,
  network: null,
  power: null,
  storage: null,
  cable: null,
  other: null,
};

/** ¿El número aparece como token en los textos? (ancla anti-invención). */
function numberAppearsIn(value: number, texts: string[]): boolean {
  const joined = scoringText(texts.join(" "));
  const tokens = joined.replace(/[^a-z0-9\s]/g, " ").split(/\s+/);
  if (tokens.includes(String(value))) return true;
  // El número dictado en PALABRA («seis», «ocho») también ancla:
  // sin esto, la cantidad que el intérprete leía de «quiero un
  // paquete de seis camaras» no se adoptaba por no venir en
  // dígitos (defecto en vivo de Jose, 2026-12-16).
  if (tokens.some((tok) => CAMERA_COUNT_WORDS[tok] === value)) return true;
  // «4K» es como el cliente dice 8 MP sin escribir el número.
  if (value === 8 && /\b4k\b/.test(joined)) return true;
  return false;
}

/**
 * Ejecuta la consulta ESTRUCTURADA de la interpretación sobre los
 * atributos deterministas. Reglas de precedencia:
 * - Lo LITERAL del mensaje actual que la capa determinista ya leyó
 *   (la tecnología con su negación, los números con su unidad, la
 *   familia técnica fuerte) NO se pisa: es un hecho del texto.
 * - El SIGNIFICADO interpretado manda sobre la familia débil o
 *   heredada y rellena los atributos que la lectura literal no
 *   alcanza (la tecnología dicha como «las de red», el formato
 *   dicho como «la que se mueve»).
 * - Los números interpretados solo valen ANCLADOS: el número tiene
 *   que aparecer en el mensaje o en el historial (la interpretación
 *   no puede inventar un «16» que el cliente no dijo).
 * - Las banderas duras (solar, UPS, rollo) interpretadas exigen
 *   rastro literal en el texto; las blandas (audio, PoE, color de
 *   noche, tracking) se aceptan del significado.
 * - Marca y exclusiones interpretadas se resuelven contra las
 *   marcas vivas de la tienda: un nombre que no es marca de la
 *   tienda no filtra nada.
 * La validación sigue siendo la de siempre (scoreRow contra el
 * registro): esta fusión decide QUÉ se busca, nunca qué existe.
 */
async function mergeIntentIntoAttrs(
  attrs: DetectedAttributes | null,
  intent: ChatIntent,
  message: string,
  historyTexts: string[],
): Promise<DetectedAttributes | null> {
  const q = intent.structured;
  if (!q) return attrs;
  const out: DetectedAttributes = {
    ...(attrs ?? emptyDetectedAttributes()),
  };
  const current = parseAttributesFromText(message);
  // Las clases-sustantivo del mensaje actual (disco, fuente,
  // biométrico) bloquean la familia interpretada igual que la
  // familia técnica fuerte: el sustantivo del pedido manda sobre
  // el contexto («disco duro pa el grabador» es un disco, no un
  // grabador, aunque la interpretación nombre la familia vecina).
  const strongCurrent =
    currentKindIsStrong(current) ||
    current.storageDevice ||
    current.powerDevice ||
    current.networkDevice ||
    current.powerBackup ||
    current.biometric;
  const intentKind = q.family
    ? (STRUCTURED_FAMILY_TO_KIND[q.family] ?? null)
    : null;
  const intentDevice = (q.alarmDevice as AlarmDevice | null) ?? null;

  // FAMILIA Y DISPOSITIVO.
  if (!strongCurrent && intentDevice) {
    out.kind = "alarm";
    out.alarmDevice = intentDevice;
    out.currentKind = "alarm";
    out.currentAlarmDevice = intentDevice;
    if (!attrs || attrs.kind !== "alarm" || attrs.alarmDevice !== intentDevice) {
      out.interpretedFamily = true;
    }
  } else if (!strongCurrent && intentKind) {
    out.kind = intentKind;
    out.currentKind = intentKind;
    if (intentKind !== "alarm" && !current.alarmDevice) {
      // El dispositivo heredado de otro tema no contamina la
      // familia nueva (su evidencia traía sensores al pool de una
      // búsqueda de grabadores).
      out.alarmDevice = null;
    }
    if (!attrs || attrs.kind !== intentKind) {
      out.interpretedFamily = true;
    }
  }

  // TECNOLOGÍA: la del mensaje actual leída literalmente (con su
  // negación) manda; la interpretada sustituye a la heredada del
  // historial, que es donde el significado del turno actual se
  // perdía («las de red» tras hablar de análogas).
  if (!current.technology && q.technology) {
    out.technology = q.technology;
  }
  // «Sin internet» INTERPRETADO (entrenamiento 2026-12-15): el
  // intérprete declara offlineCellular cuando el cliente pide
  // operar sin internet por significado, en la formulación que
  // sea; ese atributo vale como el literal y se suma a los
  // atributos fusionados.
  if (q.offlineCellular) {
    out.offlineCapable = true;
  }
  // «Sin internet» literal del mensaje actual manda sobre la
  // tecnología interpretada: el intérprete tiende a leer «sin
  // internet» como «análoga» (lo análogo no usa internet), pero el
  // producto que de verdad se ve sin internet es la cámara celular
  // 4G/LTE, que es IP: dejar la tecnología análoga interpretada
  // expulsaba del pool a TODAS las cámaras celulares (fallo en
  // vivo de la ronda 2: «venden camaras que funcionen sin
  // internet?» devolvía turrets análogas baratas como verificadas).
  // La tecnología DETERMINISTA del mensaje («la quiero análoga»)
  // no se toca: esto solo anula la interpretada. Desde el
  // entrenamiento 2026-12-15 la guarda cubre también el «sin
  // internet» INTERPRETADO (q.offlineCellular): la clase es la
  // misma venga de la capa que venga.
  if (
    (current.offlineCapable || q.offlineCellular) &&
    current.technology === null &&
    out.technology === "analog"
  ) {
    out.technology = null;
  }

  // NÚMEROS ANCLADOS. En un refinamiento, el número del fragmento
  // actual sustituye al heredado («mejor la de 5» tras pedir la
  // de 8): por eso el ancla en el mensaje actual pisa el valor
  // fusionado cuando el turno es refinamiento.
  const inMessage = (v: number) => numberAppearsIn(v, [message]);
  const inConversation = (v: number) =>
    numberAppearsIn(v, [message, ...historyTexts]);
  // Un número reclamado como CANTIDAD de cámaras por el detector
  // determinista (y ya fijado como channels) no se adopta como
  // resolución interpretada: el intérprete leía el «6» de «que
  // sean 6» como 6 MP y el ancla lo fijaba sobre el kit correcto
  // (defecto cazado por Jose, 2026-12-16). Si la resolución vino
  // escrita con su unidad («6 mp»), la capa determinista ya la
  // leyó en out.resolutionMp y esta adopción no hace falta.
  const countClaim = detectCameraCount(scoringText(message));
  if (
    q.resolutionMp !== null &&
    !(
      countClaim &&
      countClaim.count === q.resolutionMp &&
      out.channels === q.resolutionMp
    ) &&
    inConversation(q.resolutionMp) &&
    (out.resolutionMp === null ||
      (q.refinesPrevious && inMessage(q.resolutionMp)))
  ) {
    out.resolutionMp = q.resolutionMp;
  }
  if (
    q.channels !== null &&
    inConversation(q.channels) &&
    (out.channels === null || (q.refinesPrevious && inMessage(q.channels)))
  ) {
    out.channels = q.channels;
  }
  if (
    q.capacityKg !== null &&
    inConversation(q.capacityKg) &&
    out.capacityKg === null
  ) {
    out.capacityKg = q.capacityKg;
  }

  // FORMATO: solo tiene sentido en cámaras (o sin familia); en un
  // grabador o un kit un formato interpretado es ruido.
  if (
    out.format === null &&
    q.format &&
    (out.kind === "camera" || out.kind === null)
  ) {
    out.format = q.format;
  }

  // BANDERAS.
  if (q.colorNight) out.colorNight = true;
  if (q.audio) out.audio = true;
  if (q.poe) out.poe = true;
  if (q.autoTracking) out.autoTracking = true;
  const allText = scoringText([message, ...historyTexts].join(" "));
  if (q.solar && /\bsol\b|\bsolar\b/.test(allText)) out.solar = true;
  if (
    q.powerBackup &&
    /\bups\b|respaldo|bateria|apag|se va(ya)? la luz|sin luz|corte de luz/.test(
      allText,
    )
  ) {
    out.powerBackup = true;
  }
  if (q.bulkCable && /rollo|bobina|carrete|granel|pedazos|bulk/.test(allText)) {
    out.bulkCable = true;
  }
  // Clases sin familia propia que la interpretación sí nombra: el
  // disco del seguimiento («y el disco pa ese servidor?») no trae
  // «duro» ni la capacidad, pero trae la palabra «disco» y la
  // familia interpretada es almacenamiento: basta ese rastro.
  if (
    q.family === "storage" &&
    /disco|hard drive|\bhdd\b/.test(scoringText(message))
  ) {
    out.storageDevice = true;
  }
  if (
    q.family === "power" &&
    /fuente|transformador|transformer|power supply/.test(scoringText(message))
  ) {
    out.powerDevice = true;
  }

  // PUERTOS: el intérprete vuelca el conteo de un equipo de red
  // en su único campo de conteo (channels): en «switch de 8
  // puertos» ese 8 son PUERTOS, no canales de grabador. Se mueve
  // al atributo de puertos ANTES de que la regla de canales de
  // abajo lo anule por no ser familia de grabador (pasada 2,
  // 2026-12-15).
  if (out.networkDevice && out.channels !== null && out.ports === null) {
    out.ports = out.channels;
  }

  // CANALES: si la familia final es grabador o kit y el número está
  // en el mensaje con su unidad, se lee literal («servidor para 4
  // camaras»: la lectura determinista no lo recogió porque en su
  // pase la familia aún era «cámara»). Y a la inversa: sin familia
  // de grabador/kit, un número de canales no es un atributo (el
  // «grabador de 16 canales» mencionado de paso al pedir un disco
  // no convierte la búsqueda en una de grabadores).
  if (
    out.channels === null &&
    (out.kind === "kit" ||
      out.kind === "nvr" ||
      out.kind === "dvr" ||
      out.kind === "recorder")
  ) {
    const m = scoringText(message).match(
      /(\d{1,3})\s*-?\s*(?:camaras|canales|channels?|ch)\b/,
    );
    if (m) out.channels = parseInt(m[1], 10);
  }
  if (
    out.kind !== "kit" &&
    out.kind !== "nvr" &&
    out.kind !== "dvr" &&
    out.kind !== "recorder" &&
    !current.channels
  ) {
    out.channels = null;
  }

  // MARCA Y EXCLUSIONES interpretadas, resueltas contra la tienda.
  try {
    const brands = await listStoreBrands();
    if (out.brandIds.length === 0 && q.brand) {
      const found = detectBrandMentions(q.brand, brands);
      if (found.positive.ids.length > 0) {
        out.brandIds = found.positive.ids;
        out.brandLabels = found.positive.labels;
      }
    }
    for (const name of q.excludedBrands) {
      const found = detectBrandMentions(name, brands);
      found.positive.ids.forEach((id, i) => {
        if (!out.excludedBrandIds.includes(id)) {
          out.excludedBrandIds = [...out.excludedBrandIds, id];
          out.excludedBrandLabels = [
            ...out.excludedBrandLabels,
            found.positive.labels[i],
          ];
        }
      });
    }
    if (out.excludedBrandIds.length > 0) {
      const keep = out.brandIds
        .map((id, i) => ({ id, label: out.brandLabels[i] }))
        .filter(({ id }) => !out.excludedBrandIds.includes(id));
      out.brandIds = keep.map((k) => k.id);
      out.brandLabels = keep.map((k) => k.label);
    }
  } catch (error) {
    console.error("[chat] fallo resolviendo marcas interpretadas:", error);
  }

  const hasAny =
    out.brandIds.length > 0 ||
    out.excludedBrandIds.length > 0 ||
    out.resolutionMp !== null ||
    out.colorNight ||
    out.audio ||
    out.autoTracking ||
    out.solar ||
    out.batteryPowered ||
    out.powerBackup ||
    out.bulkCable ||
    out.storageDevice ||
    out.powerDevice ||
    out.networkDevice ||
    out.biometric ||
    out.accessKind !== null ||
    out.photocell ||
    out.offlineCapable ||
    out.format !== null ||
    out.kind !== null ||
    out.alarmDevice !== null ||
    out.channels !== null ||
    out.ports !== null ||
    out.poe ||
    out.technology !== null ||
    out.capacityKg !== null ||
    out.gateType !== null;
  return hasAny ? out : attrs;
}

/* ------------------------------------------------------------------ */
/* Recuperación y puntuación por atributos                             */
/* ------------------------------------------------------------------ */

type PoolRow = {
  id: string;
  sku: string;
  name: string;
  name_en: string | null;
  slug: string;
  price_client: number;
  description: string | null;
  description_en: string | null;
  specifications: string | null;
  specifications_en: string | null;
  brand_id: string | null;
  brands: { name: string; name_en: string | null } | null;
  brand_types: { name: string; name_en: string | null } | null;
  product_images:
    | Array<{ url: string; is_primary: boolean; sort_order: number | null }>
    | null;
  /** Nombres de compatibilidades/accesorios documentados (evidencia). */
  accessoryNames?: string;
};

/**
 * Carga en bloque las compatibilidades documentadas de todo el pool y
 * deja sus nombres como evidencia puntuable en cada fila: un atributo
 * puede constar solo porque el accesorio documentado lo aporta.
 */
async function attachAccessoryNames(rows: PoolRow[]): Promise<void> {
  if (rows.length === 0) return;
  try {
    const admin = createSupabaseAdminClient();
    const { data: links } = await admin
      .from("product_accessories")
      .select("product_id, accessory_product_id")
      .in(
        "product_id",
        rows.map((r) => r.id),
      )
      .limit(2000);
    if (!links || links.length === 0) return;
    const accessoryIds = [
      ...new Set(
        (links as Array<{ accessory_product_id: string }>).map((l) =>
          String(l.accessory_product_id),
        ),
      ),
    ];
    const { data: accProducts } = await admin
      .from("products")
      .select("id, name, name_en")
      .in("id", accessoryIds);
    const nameById = new Map<string, string>(
      ((accProducts ?? []) as Array<{ id: string; name: string; name_en: string | null }>).map(
        (p) => [String(p.id), `${p.name} ${p.name_en ?? ""}`],
      ),
    );
    const byProduct = new Map<string, string[]>();
    for (const link of links as Array<{
      product_id: string;
      accessory_product_id: string;
    }>) {
      const name = nameById.get(String(link.accessory_product_id));
      if (!name) continue;
      const list = byProduct.get(String(link.product_id)) ?? [];
      list.push(name);
      byProduct.set(String(link.product_id), list);
    }
    for (const row of rows) {
      const names = byProduct.get(row.id);
      if (names && names.length > 0) row.accessoryNames = names.join(" ");
    }
  } catch (error) {
    console.error("[chat] fallo cargando compatibilidades del pool:", error);
  }
}

const POOL_SELECT =
  "id, sku, name, name_en, slug, price_client, description, description_en, specifications, specifications_en, brand_id, brands ( name, name_en ), brand_types ( name, name_en ), product_images ( url, is_primary, sort_order )";

/**
 * Filtro OR de ilike sobre el registro completo (nombre, descripción y
 * ficha, en español E inglés) para un grupo de términos: la evidencia no
 * puede depender de en qué idioma quedó escrita la ficha del producto.
 */
function orIlike(terms: string[]): string {
  const parts: string[] = [];
  for (const term of terms) {
    // El término va SIN COMILLAS, aunque sea una frase con espacios.
    // Evidencia medida el 2026-12-06 contra la API real a través de
    // supabase-js (el cliente que usa esta app): con comillas
    // dobles, el cliente las codifica (%22) DENTRO del patrón y
    // PostgREST las busca como caracteres literales: TODOS los
    // grupos devolvían 0 filas («operador», «solar» y «range
    // extender» con comillas = 0; sin comillas = filas reales). El
    // HTTP 400 que se atribuyó a las frases sin comillas venía de
    // probar con curl y la URL sin codificar, no del cliente JS,
    // que codifica los espacios y las frases funcionan. Con las
    // comillas, la recuperación entera (evidencia y conceptos)
    // quedó muerta en silencio y el chat sobrevivió solo con los
    // grupos por tipo de catálogo y el universo por marca: de ahí
    // la intermitencia residual (solar, UPS, cable por rollo, el
    // operador CAME de 400 kg). Se retiran también comas y
    // paréntesis del término, que sí romperían la gramática del
    // or() sin comillas.
    const safe = term.replace(/["(),]/g, "");
    for (const column of [
      "name",
      "name_en",
      "description",
      "description_en",
      "specifications",
      "specifications_en",
    ]) {
      parts.push(`${column}.ilike.%${safe}%`);
    }
  }
  return parts.join(",");
}

/**
 * Variante de un grupo or-ilike limitada al NOMBRE del producto.
 * Los productos que NOMBRAN lo buscado entran al pool primero: un
 * término de línea comercial («rex») aparece en la descripción de
 * compatibilidad de decenas de productos, y con el tope por grupo
 * el producto que lo lleva en el nombre podía quedar fuera del
 * pool por puro orden de filas (así se perdía el ReX entre los
 * productos que solo lo mencionan).
 */
function nameGroupOf(group: string): string | null {
  const parts = group
    .split(",")
    .filter((p) => p.startsWith("name.") || p.startsWith("name_en."));
  if (parts.length === 0) return null;
  const joined = parts.join(",");
  return joined !== group ? joined : null;
}

/** Tipos de producto de la tienda (por marca), con caché corta. */
type TypeRow = { id: string; name: string; name_en: string | null };
let typesCache: { at: number; rows: TypeRow[] } | null = null;

async function listStoreTypes(): Promise<TypeRow[]> {
  if (typesCache && Date.now() - typesCache.at < BRANDS_CACHE_MS) {
    return typesCache.rows;
  }
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("brand_types")
    .select("id, name, name_en")
    .limit(500);
  if (error) throw error;
  const rows = (data ?? []) as TypeRow[];
  typesCache = { at: Date.now(), rows };
  return rows;
}

/**
 * Ids de productos cuyo TIPO de catálogo corresponde a la familia o al
 * formato pedidos (tipos «Cámaras PTZ», «Intercomunicadores»,
 * «Videoporteros»): la clasificación oficial de la tienda también es
 * evidencia, y atrapa productos cuyo nombre no trae la palabra de la
 * familia (una estación DS-KV titulada solo «Estación de Puerta»).
 */
async function fetchTypeGroupIds(
  attrs: DetectedAttributes,
): Promise<string[]> {
  const patterns: RegExp[] = [];
  if (attrs.format === "ptz") patterns.push(/ptz/);
  if (attrs.kind === "intercom") patterns.push(/intercom|video ?portero/);
  // Grabadores: la tienda clasifica cada grabador bajo el tipo
  // literal «NVR» o «DVR» de su marca; ese tipo trae al pool a los
  // grabadores cuyo nombre no trae la sigla (los Uniview «Digital
  // Video Recorder» / «Network Video Recorder»).
  if (attrs.kind === "nvr") patterns.push(/\bnvr\b/);
  if (attrs.kind === "dvr") patterns.push(/\bdvr\b/);
  if (attrs.kind === "recorder") patterns.push(/\bnvr\b|\bdvr\b/);
  // Familia alarmas: por regla de la tienda TODOS los dispositivos de
  // alarma de una marca viven bajo el tipo único «Alarmas», así que el
  // tipo trae la familia entera y el dispositivo pedido filtra después
  // por el nombre (DoorProtect, MotionProtect…).
  if (attrs.kind === "alarm") patterns.push(/alarma|alarm/);
  if (patterns.length === 0) return [];
  try {
    const types = await listStoreTypes();
    const typeIds = types
      .filter((t) =>
        patterns.some((p) =>
          p.test(scoringText(`${t.name} ${t.name_en ?? ""}`)),
        ),
      )
      .map((t) => t.id);
    if (typeIds.length === 0) return [];
    const admin = createSupabaseAdminClient();
    let query = admin
      .from("products")
      .select("id")
      .eq("active", true)
      .in("brand_type_id", typeIds)
      .order("id")
      .limit(120);
    if (attrs.brandIds.length > 0) {
      query = query.in("brand_id", attrs.brandIds);
    }
    if (attrs.excludedBrandIds.length > 0) {
      query = query.not(
        "brand_id",
        "in",
        `("${attrs.excludedBrandIds.join('","')}")`,
      );
    }
    const { data, error } = await query;
    if (error) {
      console.error("[chat] fallo en consulta por tipo:", error);
      return [];
    }
    return ((data ?? []) as Array<{ id: string }>).map((r) => r.id);
  } catch (error) {
    console.error("[chat] fallo en consulta por tipo:", error);
    return [];
  }
}

async function fetchEvidenceIds(
  attrs: DetectedAttributes,
): Promise<Set<string>> {
  const admin = createSupabaseAdminClient();
  const ids = new Set<string>();

  const groups: string[] = [];
  if (attrs.resolutionMp !== null) {
    const mp = attrs.resolutionMp;
    const terms = [`${mp} mp`, `${mp}mp`, `${mp} megap`];
    if (mp === 8) terms.push("4k");
    if (mp === 2) terms.push("1080p");
    groups.push(orIlike(terms));
  }
  if (attrs.colorNight) {
    groups.push(
      orIlike([
        "colorvu",
        "full color",
        "full-color",
        "color 24/7",
        "visión a color",
        "vision a color",
        "smart hybrid light",
      ]),
    );
  }
  if (attrs.audio) {
    groups.push(
      orIlike([
        "micrófono",
        "microfono",
        "microphone",
        "con audio",
        "audio integrado",
        "built-in mic",
      ]),
    );
  }
  if (attrs.autoTracking) {
    groups.push(
      orIlike([
        "auto tracking",
        "autotracking",
        "auto-tracking",
        "seguimiento automático",
        "seguimiento automatico",
        "smart tracking",
        "seguimiento inteligente",
      ]),
    );
  }
  if (attrs.batteryPowered) {
    groups.push(orIlike(["batería", "bateria", "battery"]));
  }
  if (attrs.solar) {
    // Todo producto cuyo registro documenta energía solar entra al
    // pool: la cámara solar real se nombra «Solar» en su propio
    // título y su ficha («40 W solar panel»).
    groups.push(orIlike(["solar"]));
  }
  if (attrs.powerBackup) {
    groups.push(orIlike(["ups", "battery backup", "respaldo"]));
  }
  if (attrs.storageDevice) {
    groups.push(
      orIlike(["disco duro", "hard drive", "purple", "skyhawk"]),
    );
  }
  if (attrs.powerDevice) {
    groups.push(
      orIlike([
        "fuente de poder",
        "fuente de alimentación",
        "fuente de alimentacion",
        "power supply",
        "transformador",
        "transformer",
      ]),
    );
  }
  if (attrs.biometric) {
    groups.push(orIlike(["huella", "fingerprint", "biometrico", "biométrico"]));
  }
  if (attrs.networkDevice) {
    groups.push(orIlike(["switch", "router", "access point"]));
  }
  if (attrs.accessKind) {
    // La evidencia del dispositivo de acceso por su nombre de
    // catálogo; scoreRow filtra después por designación, porque el
    // pool también trae a quien solo lo menciona de complemento.
    groups.push(
      orIlike(
        attrs.accessKind === "barrier"
          ? ["barrera", "barrier"]
          : attrs.accessKind === "barrier-arm"
            ? ["brazo", "pluma", "boom"]
            : attrs.accessKind === "barrier-panel"
              ? ["panel de control", "tarjeta de control", "cuadro de mando"]
              : attrs.accessKind === "turnstile"
                ? ["torniquete", "turnstile"]
                : attrs.accessKind === "bollard"
                  ? ["bolardo", "bollard"]
                  : ["unipark", "salva", "reservar plazas"],
      ),
    );
  }
  if (attrs.photocell) {
    groups.push(orIlike(["fotocelda", "fotocélula", "photocell"]));
  }
  if (attrs.bulkCable) {
    // El formato a granel se documenta por su medida o su
    // presentación (305 m, 1000 ft, plenum, bobina), no por la
    // palabra «rollo» del cliente.
    groups.push(
      orIlike([
        "1000 ft",
        "1000ft",
        "1000 feet",
        "305 m",
        "plenum",
        "bobina",
        "rollo",
      ]),
    );
  }
  if (attrs.kind === "intercom") {
    groups.push(
      orIlike([
        "intercomunicador",
        "intercom",
        "videoportero",
        "video portero",
        "frente de calle",
        "door station",
        "doorbell",
        "timbre",
        "estación de puerta",
        "estacion de puerta",
        "estación interior",
        "estacion interior",
      ]),
    );
  }
  if (attrs.alarmDevice) {
    // Evidencia del dispositivo de alarma: la línea comercial
    // (DoorProtect…) o la designación funcional (contacto magnético…)
    // en cualquier campo del registro, en ES o EN.
    groups.push(orIlike(ALARM_EVIDENCE_TERMS[attrs.alarmDevice]));
  } else if (attrs.kind === "alarm") {
    groups.push(orIlike(["alarma", "alarm", "hub", "sirena", "sensor"]));
  }
  if (attrs.channels !== null) {
    // Los canales se documentan en el nombre o la ficha («de 32
    // Canales», «32-channel input», «16-ch», «(16ch)»): el grupo
    // trae al pool a los grabadores que los declaran y scoreRow
    // verifica el número.
    groups.push(
      orIlike([
        `${attrs.channels} canales`,
        `${attrs.channels} channels`,
        `${attrs.channels} channel`,
        `${attrs.channels}ch`,
        `${attrs.channels}-ch`,
      ]),
    );
  }
  if (
    attrs.kind === "nvr" ||
    attrs.kind === "dvr" ||
    attrs.kind === "recorder"
  ) {
    // La familia grabadores también trae su evidencia por nombre:
    // sin este grupo, un pedido de grabador sin atributos de detalle
    // («necesito un servidor para camaras») no reunía pool alguno y
    // el chat negaba una familia entera que sí existe.
    groups.push(
      orIlike(
        attrs.kind === "nvr"
          ? ["nvr", "network video recorder"]
          : attrs.kind === "dvr"
            ? ["dvr", "xvr", "digital video recorder"]
            : ["nvr", "dvr", "xvr", "grabador", "video recorder"],
      ),
    );
  }
  if (attrs.kind === "camera") {
    // La familia cámaras también trae su evidencia por nombre:
    // sin este grupo, un pedido de cámara sin atributos de
    // detalle («necesito camaras pa mi casa») no reunía pool
    // alguno y el resultado dependía por entero de los conceptos
    // del intérprete: si este lo leía como saludo, el chat negaba
    // la familia entera que sí vende (fallo en vivo del
    // 2026-12-12, con y sin «hola»). Los accesorios de montaje
    // cuyo nombre menciona cámaras los expulsa scoreRow, no el
    // pool: aquí manda reunir la familia.
    groups.push(orIlike(["camara", "cámara", "camera"]));
  }
  if (attrs.offlineCapable) {
    // La evidencia del «sin internet» real: el registro documenta
    // la conexión celular (4G/LTE, ranura SIM) en el nombre o la
    // ficha. Trae candidatos al pool; la validación fina la hace
    // scoreRow con fronteras de palabra.
    groups.push(
      orIlike(["4g", "lte", "celular", "cellular", "tarjeta sim", "sim card"]),
    );
  }
  if (attrs.poe) {
    groups.push(orIlike(["poe"]));
  }
  if (attrs.technology === "ip") {
    groups.push(
      orIlike([" ip ", "ip poe", "onvif", "rtsp", "cámara ip", "camara ip", "ip camera"]),
    );
  }
  if (attrs.technology === "analog") {
    groups.push(orIlike(["turbo hd", "turbohd", "hdtvi", "hd-tvi", "tvi"]));
  }
  if (attrs.format) {
    const term =
      attrs.format === "dome"
        ? "domo"
        : attrs.format === "ptz"
          ? "ptz"
          : attrs.format;
    groups.push(`name.ilike.%${term}%,name_en.ilike.%${term}%`);
  }
  if (attrs.kind === "kit") {
    groups.push("name.ilike.%kit%");
  }
  if (attrs.kind === "gate") {
    // Sinónimos del oficio: el cliente dice «motor» y el catálogo dice
    // «operador» / «automatismo» / «motorreductor».
    groups.push(
      orIlike(["operador", "automatismo", "motorreductor", "motor"]),
    );
    if (attrs.gateType === "sliding") {
      groups.push(orIlike(["correder", "corrediz", "deslizante"]));
    }
    if (attrs.gateType === "swing") {
      groups.push(orIlike(["batiente", "abatible"]));
    }
  }
  if (attrs.capacityKg !== null) {
    // La capacidad vive en el nombre, la descripción o la ficha
    // («hojas de hasta 3 m que pesen hasta 400 kg»).
    groups.push(
      orIlike([`${attrs.capacityKg} kg`, `${attrs.capacityKg}kg`]),
    );
  }

  // Se recoge la lista de cada grupo y se fusiona en round-robin para que
  // ningún grupo (p. ej. resolución) deje fuera a los demás al llenar el tope.
  // Todas las consultas de grupo van EN PARALELO: en serie, la
  // latencia acumulada (cada grupo por nombre y por registro)
  // dejaba pools a medias cuando una consulta tardaba, y la
  // recuperación fallaba de forma intermitente.
  // Orden estable por id y tope mayor para las variantes de
  // NOMBRE: sin ORDER BY, PostgREST devuelve las filas en orden
  // arbitrario que cambia entre llamadas (escaneos paralelos) y la
  // pertenencia al grupo con tope era una moneda al aire entre
  // corridas (el operador 801MS-0020 entraba o no según la corrida,
  // con pools finales de 276 o 356 filas para la misma consulta).
  // El grupo de nombre «motor/operador…» tiene 229 productos: con
  // el tope viejo de 120 el producto pedido quedaba fuera por
  // posición; con 200 y orden estable entra siempre.
  const fetchGroup = async (
    variant: string,
    isName: boolean,
  ): Promise<string[]> => {
    try {
      let query = admin
        .from("products")
        .select("id")
        .eq("active", true)
        .or(variant)
        .order("id")
        .limit(isName ? 200 : 120);
      if (attrs.brandIds.length > 0) {
        query = query.in("brand_id", attrs.brandIds);
      }
      if (attrs.excludedBrandIds.length > 0) {
        query = query.not(
          "brand_id",
          "in",
          `("${attrs.excludedBrandIds.join('","')}")`,
        );
      }
      const { data, error } = await query;
      if (error) {
        console.error("[chat] fallo en consulta de evidencia:", error);
        return [];
      }
      return ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
    } catch (error) {
      console.error("[chat] fallo en consulta de evidencia:", error);
      return [];
    }
  };
  const variantsInOrder = groups.flatMap((group) => {
    const nameVariant = nameGroupOf(group);
    return [
      ...(nameVariant !== null
        ? [{ variant: nameVariant, isName: true }]
        : []),
      { variant: group, isName: false },
    ];
  });
  // El grupo por tipo de catálogo solo depende de los atributos:
  // arranca en paralelo con los grupos de evidencia en vez de
  // esperarlos (latencia 2026-12-15).
  const typeGroupPromise = fetchTypeGroupIds(attrs);
  const groupLists: string[][] = await Promise.all(
    variantsInOrder.map((v) => fetchGroup(v.variant, v.isName)),
  );
  // Fusión: primero TODAS las listas de nombre (cortas: los
  // productos que NOMBRAN lo buscado nunca quedan fuera por
  // dilución), después round-robin entre las listas de registro
  // completo y el grupo por tipo de catálogo.
  const nameLists: string[][] = [];
  const fullLists: string[][] = [];
  groupLists.forEach((list, i) =>
    (variantsInOrder[i].isName ? nameLists : fullLists).push(list),
  );
  const typeGroupIds = await typeGroupPromise;
  if (typeGroupIds.length > 0) fullLists.push(typeGroupIds);
  for (const list of nameLists) {
    for (const id of list) {
      ids.add(id);
      if (ids.size >= MAX_POOL_IDS) break;
    }
    if (ids.size >= MAX_POOL_IDS) break;
  }
  const maxLen = Math.max(0, ...fullLists.map((list) => list.length));
  for (let i = 0; i < maxLen && ids.size < MAX_POOL_IDS; i++) {
    for (const list of fullLists) {
      if (i < list.length) ids.add(list[i]);
      if (ids.size >= MAX_POOL_IDS) break;
    }
  }

  // Sin grupos de evidencia (solo marca/tipo): la marca acota el universo.
  if (groups.length === 0 && attrs.brandIds.length > 0) {
    try {
      const { data } = await admin
        .from("products")
        .select("id")
        .eq("active", true)
        .in("brand_id", attrs.brandIds)
        .order("name")
        .limit(MAX_POOL_IDS);
      for (const row of (data ?? []) as Array<{ id: string }>) ids.add(row.id);
    } catch (error) {
      console.error("[chat] fallo cargando productos de la marca:", error);
    }
  }

  return ids;
}

/**
 * Ids candidatos desde los CONCEPTOS interpretados: cada concepto se
 * busca como frase sobre el registro completo (nombre, descripción y
 * ficha en ES y EN) y contra los nombres de tipo de catálogo. Es la
 * vía general que sustituye a las listas de sinónimos por familia: el
 * significado lo resuelve la interpretación, la evidencia la pone la
 * base de datos.
 */
async function fetchConceptIds(
  concepts: string[],
  attrs: DetectedAttributes,
): Promise<Set<string>> {
  const admin = createSupabaseAdminClient();
  const ids = new Set<string>();
  const groupLists: string[][] = [];
  const nameLists: string[][] = [];

  const applyBrandFilters = <
    Q extends {
      in: (c: string, v: string[]) => Q;
      not: (c: string, o: string, v: string) => Q;
    },
  >(
    query: Q,
  ): Q => {
    let q = query;
    if (attrs.brandIds.length > 0) q = q.in("brand_id", attrs.brandIds);
    if (attrs.excludedBrandIds.length > 0) {
      q = q.not(
        "brand_id",
        "in",
        `("${attrs.excludedBrandIds.join('","')}")`,
      );
    }
    return q;
  };

  // En paralelo, por la misma razón que en la evidencia: la
  // latencia en serie dejaba pools a medias de forma intermitente.
  const conceptVariants: Array<{ variant: string; isName: boolean }> = [];
  for (const concept of concepts) {
    const term = concept.trim();
    if (term.length < 2) continue;
    // Variante en plural del concepto: el registro puede decir
    // «fugas de agua» donde el concepto dice «fuga de agua»; la
    // variante solo alimenta el pool, la validación decide.
    const pluralVariant = term
      .split(/\s+/)
      .map((w) => (w.length > 3 && !w.endsWith("s") ? `${w}s` : w))
      .join(" ");
    const terms = pluralVariant !== term ? [term, pluralVariant] : [term];
    const fullGroup = orIlike(terms);
    const nameVariant = nameGroupOf(fullGroup);
    if (nameVariant !== null) {
      conceptVariants.push({ variant: nameVariant, isName: true });
    }
    conceptVariants.push({ variant: fullGroup, isName: false });
  }
  const fetchedLists = await Promise.all(
    conceptVariants.map(async ({ variant, isName }) => {
      try {
        const query = applyBrandFilters(
          admin
            .from("products")
            .select("id")
            .eq("active", true)
            .or(variant)
            .order("id")
            .limit(isName ? 200 : 80),
        );
        const { data, error } = await query;
        if (error) {
          console.error("[chat] fallo en consulta por concepto:", error);
          return [];
        }
        return ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
      } catch (error) {
        console.error("[chat] fallo en consulta por concepto:", error);
        return [];
      }
    }),
  );
  fetchedLists.forEach((list, i) => {
    if (conceptVariants[i].isName) nameLists.push(list);
    else groupLists.push(list);
  });

  // Tipos de catálogo cuyo nombre coincide con un concepto («Detectores
  // de Incendio» para «detector de humo»): la clasificación oficial de
  // la tienda también es evidencia del significado.
  try {
    const types = await listStoreTypes();
    const conceptTexts = concepts.map((c) => scoringText(c));
    const typeIds = types
      .filter((t) => {
        const name = scoringText(`${t.name} ${t.name_en ?? ""}`);
        return conceptTexts.some(
          (c) =>
            name.includes(c) ||
            c
              .split(/\s+/)
              .filter((w) => w.length >= 4)
              .every((w) => name.includes(w)),
        );
      })
      .map((t) => t.id);
    if (typeIds.length > 0) {
      const query = applyBrandFilters(
        admin
          .from("products")
          .select("id")
          .eq("active", true)
          .in("brand_type_id", typeIds)
          .order("id")
          .limit(120),
      );
      const { data, error } = await query;
      if (!error && data) {
        groupLists.push(
          ((data ?? []) as Array<{ id: string }>).map((row) => row.id),
        );
      }
    }
  } catch (error) {
    console.error("[chat] fallo en tipos por concepto:", error);
  }

  // Primero todas las listas de nombre (los que NOMBRAN el
  // concepto), después round-robin con el registro completo y los
  // tipos: la dilución por round-robin dejaba fuera, por orden de
  // filas, a productos que solo entraban por un grupo concurrido.
  for (const list of nameLists) {
    for (const id of list) {
      ids.add(id);
      if (ids.size >= MAX_POOL_IDS) break;
    }
    if (ids.size >= MAX_POOL_IDS) break;
  }
  const maxLen = Math.max(0, ...groupLists.map((list) => list.length));
  for (let i = 0; i < maxLen && ids.size < MAX_POOL_IDS; i++) {
    for (const list of groupLists) {
      if (i < list.length) ids.add(list[i]);
      if (ids.size >= MAX_POOL_IDS) break;
    }
  }
  return ids;
}

function extractMpNumbers(text: string): number[] {
  const found = new Set<number>();
  for (const match of text.matchAll(/(\d{1,2})\s*(?:mp|megapixeles|megapixel)\b/g)) {
    found.add(parseInt(match[1], 10));
  }
  if (/\b4k\b/.test(text)) found.add(8);
  return [...found];
}

function matchesResolution(row: PoolRow, mp: number, nameText: string, fullText: string): boolean {
  const fromName = extractMpNumbers(nameText);
  if (fromName.length > 0) return fromName.includes(mp);
  const fromFull = extractMpNumbers(fullText);
  if (fromFull.length === 0) return false;
  return Math.max(...fromFull) === mp;
}

/**
 * Tecnología real de un producto según su nombre, su ficha y su SKU.
 * Una ficha que declara TVI/Turbo HD manda: es análoga aunque mencione
 * «coaxial» junto a señales de red. Las IP se reconocen por el «IP» del
 * nombre, por ONVIF/RTSP/Ethernet/RJ45 en la ficha o por las familias de
 * SKU de red (DS-2CD/2DE/2XS, IPC). El «coaxial» a secas solo cuenta como
 * análoga cuando no hay ninguna señal de red.
 */
function classifyTechnology(
  row: PoolRow,
  nameText: string,
  fullText: string,
): Technology | null {
  const skuText = scoringText(row.sku);
  const hasTvi =
    /turbo ?hd|turbohd|hdtvi|hd tvi|\btvi\b/.test(fullText) ||
    /\b2ce\d|\b2cc\d/.test(skuText);
  if (hasTvi) return "analog";
  // Un NVR es, por definición del propio nombre (Network Video
  // Recorder), un grabador de red: tecnología IP aunque su ficha no
  // repita «ONVIF» en el texto que llegó al pool. Sin esta regla, el
  // NVR correcto no verificaba el atributo tecnología y el resultado
  // quedaba a merced de la redacción del modelo.
  if (/\bnvr\b/.test(nameText)) return "ip";
  const hasNet =
    /\bip\b/.test(nameText) ||
    /onvif|rtsp|ethernet|rj ?45/.test(fullText) ||
    /\b2cd\d|\b2de\d|\b2xs\d/.test(skuText) ||
    /^ipc\b/.test(skuText);
  if (hasNet) return "ip";
  if (/coaxial|\bbnc\b/.test(fullText)) return "analog";
  return null;
}

const COLOR_NIGHT_RE =
  /colorvu|full color|color 24 7|24 7 color|smart hybrid light|vision a color|imagen a color/;
const AUDIO_RE =
  /microfono|microphone|built in mic|mic integrado|con audio|audio integrado|incluye audio/;
const AUTO_TRACKING_RE =
  /auto ?tracking|autotracking|seguimiento automatico|smart tracking|seguimiento inteligente/;
const SOLAR_RE = /solar/;
const POWER_BACKUP_RE =
  /\bups\b|battery backup|uninterruptible|ininterrumpida/;
const BULK_CABLE_RE =
  /\b1000 ?ft\b|1000 ?feet|\b305 ?m\b|plenum|bobina|carrete|\brollo\b/;

type ScoredProduct = {
  card: ChatProductCard;
  matched: string[];
  missing: string[];
  score: number;
  nameHits: number;
  /**
   * Cumple TODOS los atributos «duros» pedidos (capacidad en kg,
   * canales, solar, UPS, cable a granel, resolución en MP y
   * tecnología IP/análoga): los que el cliente nombró como
   * requisito y cuyo cumplimiento la ficha verifica de forma
   * binaria. Cuando el mejor candidato los cumple, la vía por
   * atributos manda sobre la interpretación (precedencia 1).
   */
  hardOk: boolean;
  /** Exceso de capacidad sobre lo pedido (0 si no se pidió capacidad). */
  capacityDelta: number;
  /**
   * El NOMBRE del producto declara la familia pedida (DoorProtect,
   * «Contacto Magnético…»), no solo su tipo de catálogo. Es la
   * evidencia más fuerte de identidad: sin ella, el orden por precio
   * enterraba el producto nombrado bajo los contactos más baratos de
   * la familia y el modelo negaba su existencia (fallo «quiero un
   * DoorProtect», 2026-12-06).
   */
  familyNameMatch: boolean;
  /**
   * El conteo de canales PRINCIPAL del producto (el primer número
   * de canales de su nombre) es exactamente el pedido. Un híbrido
   * «16 Channel DVR + 4 CH IP» menciona el 4 de paso: sirve para 4
   * cámaras, pero el producto QUE el cliente pidió es el de 4
   * canales nativos, y va primero.
   */
  primaryChannelExact: boolean;
  /**
   * Clase del producto frente a la CANTIDAD de cámaras pedida
   * (regla dura de Jose, cazada dos veces en vivo el 2026-12-16):
   * - "exact": su conteo principal declarado ES la cantidad pedida
   *   (kit fijo de ese tamaño).
   * - "covers": entrega la cantidad pedida sin ser su conteo
   *   principal (kit configurable cuyo rango la incluye, o el
   *   conteo aparece declarado entre sus números).
   * - "other": declara OTRO tamaño que no cubre lo pedido (un kit
   *   fijo de 4 frente a un pedido de 6).
   * - "undeclared": su nombre no declara ningún conteo (el bundle
   *   Epcom XR18/XE43D no declara cuántas cámaras trae y lideró un
   *   pedido de 6 siendo de 4).
   * - null: no se pidió cantidad.
   */
  channelClass: "exact" | "covers" | "other" | "undeclared" | null;
  /**
   * Tamaño declarado del producto frente a la cantidad pedida:
   * para "exact"/"covers" es la cantidad pedida (la entrega); para
   * "other" es su tamaño declarado (el principal, o el borde del
   * rango más cercano a lo pedido); para "undeclared", null.
   */
  channelSize: number | null;
  /**
   * Ajuste al escenario exigente descrito por el cliente (área
   * grande y/o de noche, auditoría UX ronda 2): premia la
   * tecnología IP, la resolución documentada alta y el alcance
   * infrarrojo documentado. Solo ordena cuando el escenario está
   * activo en los atributos; en 0 para todos no mueve nada.
   */
  scenarioFit: number;
  /**
   * El producto ES el equipo completo de la familia pedida, no
   * un componente o accesorio suyo (pasada 2, 2026-12-15): en
   * videoporteros, los soportes y módulos CAME cuyo nombre
   * menciona el intercomunicador lideraban sobre los equipos
   * completos por precio. Solo ordena; no filtra.
   */
  completeDevice: boolean;
  /**
   * El producto es el NÚCLEO del sistema de alarma (el Hub /
   * panel central): ante un pedido genérico de alarma sin
   * dispositivo nombrado, el cerebro del sistema lidera y los
   * sensores y repetidores van después (pasada 2, 2026-12-15).
   * Solo ordena dentro de la familia de alarmas.
   */
  alarmCore: boolean;
};

/**
 * ¿El producto ES un motor/operador de portón? La palabra sustantiva
 * manda: operador, automatismo/automatización, motorreductor, reductor
 * o «motor». Que el nombre mencione el portón NO basta: los repuestos
 * de la familia (módulos de rack «para portones corredizos de hasta
 * 600 kg», cajas de cimentación FROG, brazos, paneles de control)
 * describen el portón y sus kilos sin ser motores, y colaban como si lo
 * fueran con su capacidad «cumplida».
 */
function isGateProduct(nameText: string, typeText: string): boolean {
  // EXCLUSIONES DE FAMILIA (defecto cazado por Jose en vivo,
  // 2026-12-20): hay dispositivos CON motor que no abren ningún
  // portón y colaban por la palabra fuerte del nombre. El caso
  // patrón: el CAME 001UNIP, «Motorreductor UNIPARK … para
  // reservar plazas de estacionamiento», es un SALVA-PLAZAS de
  // parking y el chat lo presentó PRIMERO ante «Necesito un
  // motor para el portón de mi casa». La misma fuga dejaba pasar
  // los operadores de BARRERA (DoorKing 1601/1602, GARD, la
  // barrera de cadena CAT: la rama fuerte no heredó la exclusión
  // de barrera que la rama de «motor» a secas sí tenía), los
  // torniquetes motorizados y los bolardos. Ninguno abre un
  // portón: cada uno tiene su propia sub-intención
  // (attrs.accessKind, que NO pasa por esta función). El veto va sobre el NOMBRE (donde
  // vive la designación del dispositivo), nunca sobre la ficha:
  // la descripción de un operador legítimo puede mencionar la
  // barrera que coordina sin ser una.
  if (
    /unipark|reservar plazas|plazas de estacionamiento|salva ?plazas|parking (lock|saver)|\bbarrera\b|\bbarrier\b|torniquete|turnstile|\bbolardo\b|\bbollard\b/.test(
      nameText,
    )
  ) {
    return false;
  }
  // REPUESTOS, no operadores (misma corrida, batería posterior):
  // la línea de repuestos CAME (SKU 119RI…: «Placa de fijación
  // del operador», «Cubierta del motor de engranajes», «Unidad
  // de motor - BX») validaba por «operador»/«motor» en la cabeza
  // y un «BX Montaje del motor 400KG» llegó a presentarse como
  // el motor de 400 kg pedido: una pieza no abre un portón. Y
  // fuera de esa línea, la designación que ARRANCA por nombre
  // de pieza (montaje, cubierta, placa, conjunto…) es una pieza
  // aunque el resto del nombre nombre el operador al que sirve;
  // el arranque manda porque un operador legítimo puede llevar
  // «con cubierta metálica» a mitad de nombre (DoorKing 9150).
  if (/\b119ri[a-z]*\d+\b/.test(nameText)) {
    return false;
  }
  // La serie 88001 de CAME es su línea de repuestos (verificado
  // sobre el catálogo activo: 73 de 73 son ensamblajes, cubiertas,
  // montajes, acoplamientos, juntas de control y transformadores;
  // ninguno es un operador completo). Sus nombres de pieza
  // («Axo Serie Motor Transm. Acoplamiento») colaban por «motor»
  // tras el nombre de la línea, donde el veto por arranque de
  // designación no llega.
  if (/\b88001\b/.test(nameText)) {
    return false;
  }
  if (
    /—\s*(montaje|montura|ensamblaje|conjunto|cubierta|placa|engranaje|brida|carcasa|tapa|radar|grupo|motor assemb|mounting|cover|plate|flange|housing)\b/.test(
      nameText,
    )
  ) {
    return false;
  }
  const strong =
    /operador|automatismo|automatizacion|motorreductor|\breductor\b/;
  // El sustantivo manda en la CABEZA del nombre: lo que va tras
  // «para» / «for» es el complemento (el producto es un accesorio
  // DE un operador, no el operador). Sin este corte, la «Cadena #40
  // para operador de portón corredizo» validaba como motor y salía
  // primera ante «motor para portón corredizo de 400 kg» porque su
  // descripción heredaba la capacidad del operador al que sirve.
  const head = nameText.split(/\s+(?:para|for)\s+/)[0];
  if (strong.test(head) || strong.test(typeText)) return true;
  // «Motor» a secas también vale, pero una barrera de estacionamiento no
  // es un motor de portón aunque lleve motor.
  if (/\bmotor\b/.test(head) && !/barrera|barrier/.test(nameText)) {
    return true;
  }
  return false;
}

/**
 * ¿El producto ES el dispositivo de acceso pedido (barrera, su
 * brazo, su panel, torniquete, bolardo, salva-plazas)? La misma
 * disciplina que isGateProduct: manda la designación en la CABEZA
 * del nombre (lo que va tras «para/for» es el complemento: el
 * producto es un accesorio DE la barrera, no la barrera). Antes
 * bastaba que el nombre mencionara «barrera» y ante «barrera para
 * controlar la entrada del parqueo» lideraba el panel de control
 * 801QA-0030 («Panel de control para una barrera…»), seguido de un
 * obstáculo de carros de compras, un kit de herrajes y una brida:
 * ninguno controla la entrada de nada (batería 2026-12-20, G8).
 * Los repuestos CAME 119RI… y 88001… quedan fuera como en
 * portones, y cada familia veta a las vecinas.
 */
function isAccessProduct(kind: AccessKind, nameText: string): boolean {
  if (/\b119ri[a-z]*\d+\b/.test(nameText) || /\b88001\b/.test(nameText)) {
    return false;
  }
  const head = nameText.split(/\s+(?:para|for)\s+/)[0];
  // Designación que arranca por nombre de PIEZA: es una pieza del
  // dispositivo, no el dispositivo (el arranque manda: la barrera
  // real puede llevar «con panel ZL38» o «brazo de hasta 3 m» a
  // mitad de nombre). El brazo y el panel pedidos como sujeto se
  // validan por su propia rama, sin este veto.
  const partHead =
    /—\s*(montaje|montura|ensamblaje|conjunto|cubierta|placa|engranaje|brida|carcasa|tapa|articulacion|accesorio|soporte|base|kit de|hoja|corona|codificador|extension|tubo|barra|boom|brazo|pluma|panel|tarjeta|cuadro|fotocelda|fotocelula|detector|receptor|fuente|mounting|cover|plate|flange|housing|bracket|leaf)\b/.test(
      nameText,
    );
  switch (kind) {
    case "barrier": {
      if (
        partHead ||
        /torniquete|turnstile|bolardo|bollard|unipark|salva ?plazas|reservar plazas|carro de compras|shopping cart|longitud de la pluma|seccion de tubo|brazo de barrera|pluma de barrera|barrier arm(?! operator)/.test(
          nameText,
        )
      ) {
        return false;
      }
      // La barrera real se designa en la cabeza («Barrera
      // vehicular…», «Barrera automática GARD…», «Operador de
      // barrera vehicular…»); la de cadena CAT se designa por su
      // poste con motorreductor y la barrera va de complemento.
      return (
        /barrera|barrier/.test(head) ||
        (/\bposte\b/.test(head) && /motorreductor/.test(head))
      );
    }
    case "barrier-arm": {
      if (
        /—\s*(kit de|brida|articulacion|accesorio|soporte|montaje|conjunto)\b/.test(
          nameText,
        ) ||
        /torniquete|turnstile|unipark/.test(nameText)
      ) {
        return false;
      }
      // El brazo/pluma suelto se designa por la pieza misma al
      // arrancar («— Brazo para barrera…»), y la pluma tubular de
      // CAME por su medida («longitud de la pluma», «sección de
      // tubo») aunque arranque «Barrera de…». El operador completo
      // menciona el brazo a mitad de nombre («brazo de hasta 3 m
      // (no incluido)») y no es la pieza.
      return (
        (/—\s*(brazo|pluma|boom)\b/.test(nameText) ||
          /longitud de la pluma|seccion de tubo/.test(nameText)) &&
        /barrera|barrier|gard|pluma|boom/.test(nameText)
      );
    }
    case "barrier-panel": {
      return (
        /panel de control|tarjeta de control|cuadro de mando|control panel|control board/.test(
          head,
        ) && /barrera|barrier|gard/.test(nameText)
      );
    }
    case "turnstile": {
      if (
        partHead ||
        /barrera|barrier|bolardo|bollard|unipark|carro de compras|shopping cart/.test(
          nameText,
        )
      ) {
        return false;
      }
      return /torniquete|turnstile/.test(head);
    }
    case "bollard": {
      // La extensión de PVC de un bolardo se designa «PVC
      // extensión de bolardo»: la pieza va tras el material y el
      // veto por arranque no la ve.
      if (
        partHead ||
        /extension/.test(nameText) ||
        /barrera|barrier|torniquete|turnstile|unipark/.test(nameText)
      ) {
        return false;
      }
      return /bolardo|bollard/.test(head);
    }
    case "parking-saver": {
      if (partHead || /barrera|barrier|torniquete|turnstile|bolardo|bollard/.test(nameText)) {
        return false;
      }
      return /unipark|salva ?plazas|reservar plazas|parking (lock|saver)/.test(
        nameText,
      );
    }
  }
}

/**
 * ¿El producto ES el dispositivo de alarma pedido (o, sin dispositivo
 * nombrado, pertenece a la familia de alarmas)? El nombre manda: la
 * línea comercial (DoorProtect, MotionProtect, FireProtect…) o la
 * designación funcional («Contacto Magnético Inalámbrico…») viven en
 * el nombre, y el tipo de catálogo de la familia es el genérico
 * «Alarmas» para todos los dispositivos. La ficha completa NO se usa
 * como evidencia del dispositivo: la descripción de un hub enumera los
 * sensores compatibles y colaría el hub como si fuera cada sensor.
 */
function isAlarmProduct(
  nameText: string,
  typeText: string,
  device: AlarmDevice | null,
): boolean {
  if (device) {
    return ALARM_DEVICE_PRODUCT_RES[device].test(`${nameText} ${typeText}`);
  }
  return (
    /alarma|alarm/.test(typeText) ||
    ALARM_ANY_DEVICE_RE.test(nameText) ||
    /\bhub\b|keypad|teclado|panel de control|space ?control|control remoto|llavero|key ?fob|mando a distancia|repetidor|range extender|\brex\b|extensor/.test(
      nameText,
    )
  );
}

/**
 * ¿El nombre marca el producto como ACCESORIO de cámara (soporte, caja
 * de conexiones, montaje) y no como cámara? Esos productos traen
 * «para cámaras …» en el título y colaban en la familia cámara por esa
 * mención («Caja de Conexiones Ajax para Cámaras Bullet» ante «cámaras
 * de la marca Ajax»).
 */
function isCameraAccessoryName(nameText: string): boolean {
  if (
    /^(soporte|caja de conexiones|base|montaje|bracket|junction box)\b/.test(
      nameText,
    )
  ) {
    return true;
  }
  if (/caja de conexiones|junction box/.test(nameText)) return true;
  return (
    /(soporte|montaje|bracket)/.test(nameText) &&
    /para camaras|para camara|for cameras?/.test(nameText)
  );
}

/**
 * Capacidades en kg declaradas en un texto. La forma corrida
 * («hasta 400 kg», «600kg») no es la única: las fichas en tabla
 * guardan la capacidad como CELDA con la unidad en la etiqueta y el
 * valor después («Max. weight of leaf (kg) 400», «Peso máximo (kg):
 * 400») o con la unidad entre paréntesis tras el valor («400
 * (kg)»). Sin leer esas formas, el operador CAME 801MS-0020 —cuya
 * capacidad vive solo en la celda de su ficha y en su descripción—
 * no verificaba nunca los 400 kg pedidos.
 */
function extractKgValues(text: string): number[] {
  const values = [...text.matchAll(/(\d{2,4})\s*kg\b/g)].map((m) =>
    parseInt(m[1], 10),
  );
  for (const match of text.matchAll(
    /(?:kg|kilogramos?|kilograms?)\s*[)\].:;,\-–—]*\s*(\d{2,4})\b/g,
  )) {
    values.push(parseInt(match[1], 10));
  }
  for (const match of text.matchAll(/(\d{2,4})\s*\(\s*kg\s*\)/g)) {
    values.push(parseInt(match[1], 10));
  }
  return values;
}

/**
 * Alcance infrarrojo documentado, en metros: las fichas lo
 * declaran como «IR distance: 30 m», «alcance IR de 30 m»,
 * «Smart IR, 100 ft» y formas parecidas. Se leen solo las cifras
 * pegadas a la mención IR/infrarrojo/visión nocturna, en metros o
 * en pies (convertidos); sin esa mención no hay alcance probado
 * y devuelve 0.
 */
function extractIrMeters(text: string): number {
  let max = 0;
  for (const m of text.matchAll(
    /(ir|infrarrojo|infrared|vision nocturna|night vision)[^.]{0,45}?(\d{2,3})\s?m\b/g,
  )) {
    max = Math.max(max, parseInt(m[2], 10));
  }
  for (const m of text.matchAll(
    /(\d{2,3})\s?m\b[^.]{0,25}(ir|infrarrojo|infrared|vision nocturna|night vision)/g,
  )) {
    max = Math.max(max, parseInt(m[1], 10));
  }
  for (const m of text.matchAll(
    /(ir|infrarrojo|infrared|vision nocturna|night vision)[^.]{0,45}?(\d{2,3})\s?(ft|feet|pies)\b/g,
  )) {
    max = Math.max(max, Math.round(parseInt(m[2], 10) / 3.281));
  }
  for (const m of text.matchAll(
    /(\d{2,3})\s?(ft|feet|pies)\b[^.]{0,25}(ir|infrarrojo|infrared|vision nocturna|night vision)/g,
  )) {
    max = Math.max(max, Math.round(parseInt(m[1], 10) / 3.281));
  }
  return max;
}

function scoreRow(
  row: PoolRow,
  attrs: DetectedAttributes,
  locale: Locale,
): ScoredProduct | null {
  // Filtros duros: la marca pedida y el tipo de producto pedido mandan.
  if (attrs.brandIds.length > 0) {
    if (!row.brand_id || !attrs.brandIds.includes(row.brand_id)) return null;
  }
  // Filtro duro negativo: un producto de la marca que el cliente excluyó
  // («que no sea Hikvision») jamás puntúa, venga del grupo que venga.
  if (row.brand_id && attrs.excludedBrandIds.includes(row.brand_id)) {
    return null;
  }

  const nameText = scoringText(`${row.name} ${row.name_en ?? ""}`);
  const typeText = scoringText(
    `${row.brand_types?.name ?? ""} ${row.brand_types?.name_en ?? ""}`,
  );
  const fullText = scoringText(
    [
      row.name,
      row.name_en ?? "",
      plainTextFromHtml(row.description ?? ""),
      plainTextFromHtml(row.description_en ?? ""),
      plainTextFromHtml(row.specifications ?? ""),
      plainTextFromHtml(row.specifications_en ?? ""),
      row.accessoryNames ?? "",
    ].join(" "),
  );

  if (attrs.kind) {
    // Grabador según su registro: la sigla (NVR/DVR/XVR), la
    // designación completa («Network Video Recorder», «Digital
    // Video Recorder» — así nombra Uniview a los suyos, sin la
    // sigla suelta) o el tipo de catálogo de la tienda. Un kit que
    // nombra su grabador no es un grabador suelto.
    const isKitName = /\bkits?\b/.test(nameText) || /\bkits?\b/.test(typeText);
    const isNvrRow =
      (/\bnvr\b/.test(nameText) ||
        /network video recorder/.test(nameText) ||
        /\bnvr\b/.test(typeText)) &&
      !isKitName;
    const isDvrRow =
      (/\bdvr\b|\bxvr\b/.test(nameText) ||
        /digital video recorder/.test(nameText) ||
        /\bdvr\b/.test(typeText)) &&
      !isKitName;
    const kindOk =
      attrs.kind === "camera"
        ? (/camara|camera/.test(nameText) || /camara|camera/.test(typeText)) &&
          // Una estación de puerta «con cámara de 2 MP» es un video
          // portero, no una cámara: la familia intercomunicador manda.
          !INTERCOM_PRODUCT_RE.test(nameText) &&
          !INTERCOM_PRODUCT_RE.test(typeText) &&
          // Un grabador cuyo nombre menciona cámaras («16 Channel
          // DVR + 4 CH 4MP IP Camera») NO es una cámara: su
          // sustantivo es el grabador, y colarse en una búsqueda de
          // cámaras análogas fue un fallo en vivo (2026-12-06).
          !isNvrRow &&
          !isDvrRow
        : attrs.kind === "kit"
          ? /\bkit\b/.test(nameText) || /\bkit\b/.test(typeText)
          : attrs.kind === "nvr"
            ? isNvrRow
            : attrs.kind === "recorder"
              ? isNvrRow || isDvrRow
              : attrs.kind === "gate"
                ? attrs.accessKind
                  ? isAccessProduct(attrs.accessKind, nameText)
                  : attrs.photocell
                    ? /fotocelda|fotocelula|photocell/.test(nameText)
                    : isGateProduct(nameText, typeText)
                : attrs.kind === "intercom"
                  ? INTERCOM_PRODUCT_RE.test(nameText) ||
                    INTERCOM_PRODUCT_RE.test(typeText)
                  : attrs.kind === "alarm"
                    ? isAlarmProduct(nameText, typeText, attrs.alarmDevice)
                    : isDvrRow;
    if (!kindOk) return null;
  }

  // En consultas de cámaras (familia cámara o un formato de cámara), un
  // accesorio de montaje nunca es el producto pedido aunque su título
  // mencione el formato («Soporte de Pared … para Cámaras PTZ»).
  if (
    (attrs.kind === "camera" ||
      attrs.colorNight ||
      (attrs.kind === null && attrs.format !== null)) &&
    isCameraAccessoryName(nameText)
  ) {
    return null;
  }

  // Tecnología pedida (IP frente a análoga): la contraria probada queda
  // fuera, como la marca o el tipo; la no documentada solo pierde el punto.
  // EXCEPCIÓN «sin internet» (ronda 2): si el cliente pidió que funcione
  // sin internet y el registro documenta conexión celular (4G/LTE), esa
  // evidencia manda sobre la tecnología: la cámara celular ES la
  // respuesta al «sin internet», y una tecnología interpretada o
  // heredada («análoga» porque «lo análogo no usa internet») no puede
  // expulsarla del pool antes de puntuar.
  const offlineCellularEvidence =
    attrs.offlineCapable && /\b4g\b|\blte\b|celular|cellular/.test(fullText);
  const technology = classifyTechnology(row, nameText, fullText);
  if (
    attrs.technology &&
    technology !== null &&
    technology !== attrs.technology &&
    !offlineCellularEvidence
  ) {
    return null;
  }

  const matched: string[] = [];
  const missing: string[] = [];
  let nameHits = 0;
  const track = (
    ok: boolean,
    label: string,
    nameOk: boolean,
    active: boolean,
  ) => {
    if (!active) return;
    if (ok) {
      matched.push(label);
      if (nameOk) nameHits += 1;
    } else {
      missing.push(label);
    }
  };

  const L = {
    resolution: `${attrs.resolutionMp} MP`,
    colorNight:
      locale === "en" ? "color night vision (ColorVu)" : "visión nocturna a color (ColorVu)",
    audio: locale === "en" ? "audio/microphone" : "audio/micrófono",
    autoTracking:
      locale === "en"
        ? "auto tracking"
        : "auto tracking (seguimiento automático)",
    format: attrs.format ?? "",
    channels:
      attrs.kind === "kit"
        ? locale === "en"
          ? `${attrs.channels} cameras`
          : `${attrs.channels} cámaras`
        : locale === "en"
          ? `${attrs.channels} channels`
          : `${attrs.channels} canales`,
    solar: locale === "en" ? "solar power (solar panel)" : "energía solar (panel solar)",
    batteryPowered:
      locale === "en" ? "battery powered" : "alimentación a batería",
    powerBackup:
      locale === "en" ? "battery backup (UPS)" : "respaldo de energía (UPS)",
    bulkCable:
      locale === "en" ? "bulk cable (roll/spool)" : "cable por rollo/bobina",
    storageDevice: locale === "en" ? "hard drive" : "disco duro",
    powerDevice:
      locale === "en" ? "power supply / transformer" : "fuente de poder / transformador",
    networkDevice:
      locale === "en" ? "network device (switch/router)" : "equipo de red (switch/router)",
    biometric:
      locale === "en" ? "fingerprint / biometric" : "huella / biométrico",
    photocell: locale === "en" ? "photocell" : "fotocelda",
    offlineCapable:
      locale === "en"
        ? "works without internet (cellular 4G/LTE)"
        : "funciona sin internet (celular 4G/LTE)",
    poe: "PoE",
    technology:
      attrs.technology === "ip"
        ? "IP"
        : locale === "en"
          ? "analog (Turbo HD)"
          : "análoga (Turbo HD)",
  };

  let resolutionOk = false;
  if (attrs.resolutionMp !== null) {
    resolutionOk = matchesResolution(row, attrs.resolutionMp, nameText, fullText);
    track(resolutionOk, L.resolution, extractMpNumbers(nameText).includes(attrs.resolutionMp), true);
  }
  if (attrs.colorNight) {
    track(COLOR_NIGHT_RE.test(fullText), L.colorNight, COLOR_NIGHT_RE.test(nameText), true);
  }
  if (attrs.audio) {
    track(AUDIO_RE.test(fullText), L.audio, AUDIO_RE.test(nameText), true);
  }
  if (attrs.autoTracking) {
    track(
      AUTO_TRACKING_RE.test(fullText),
      L.autoTracking,
      AUTO_TRACKING_RE.test(nameText),
      true,
    );
  }
  if (attrs.format) {
    const formatRe =
      attrs.format === "bullet"
        ? /bullet|bala/
        : attrs.format === "turret"
          ? /turret|torreta/
          : attrs.format === "dome"
            ? /domo|dome/
            : /ptz|speed dome/;
    track(
      formatRe.test(nameText) || formatRe.test(typeText),
      L.format,
      formatRe.test(nameText),
      true,
    );
  }
  let channelsOk = false;
  let primaryChannelExact = false;
  let channelClass: ScoredProduct["channelClass"] = null;
  let channelSize: number | null = null;
  if (attrs.channels !== null) {
    const requestedChannels = attrs.channels;
    const orderedChannelNumbers: number[] = [];
    for (const match of nameText.matchAll(/(\d{1,3})\s*-?\s*(?:camaras|canales|channels?|ch)\b/g)) {
      const v = parseInt(match[1], 10);
      if (v >= 1 && v <= 128) orderedChannelNumbers.push(v);
    }
    channelsOk = orderedChannelNumbers.includes(requestedChannels);
    // Kit CONFIGURABLE por rango («4 a 16 cámaras»): la
    // cantidad pedida DENTRO del rango sí la cumple el kit (se
    // configura a ese número de cámaras en su propia ficha),
    // aunque no sea un kit fijo de ese número. Valida el
    // atributo duro, pero NO se marca exacto primario: un kit
    // fijo de ese número exacto sigue mandando en el orden.
    // Sin esto, pedir 6 cámaras dejaba al kit configurable que
    // sí cubre 6 por debajo de un kit fijo de 4 (batería
    // 2026-12-16, frase de Jose).
    const declaredRanges: Array<[number, number]> = [];
    for (const range of nameText.matchAll(
      /(\d{1,3})\s+a\s+(\d{1,3})\s*-?\s*(?:camaras|canales|channels?|ch)\b/g,
    )) {
      const lo = parseInt(range[1], 10);
      const hi = parseInt(range[2], 10);
      if (lo >= 1 && hi <= 128 && lo < hi) declaredRanges.push([lo, hi]);
    }
    if (!channelsOk) {
      channelsOk = declaredRanges.some(
        ([lo, hi]) => requestedChannels >= lo && requestedChannels <= hi,
      );
    }
    primaryChannelExact = orderedChannelNumbers[0] === requestedChannels;
    // Clasificación para la REGLA DURA de cantidad (Jose, dos
    // veces en vivo el 2026-12-16): con la cantidad pedida, un
    // kit fijo de otro tamaño o uno que no declara su tamaño NO
    // puede liderar ni acompañar si existe kit que sí la entrega.
    if (primaryChannelExact) {
      channelClass = "exact";
      channelSize = requestedChannels;
    } else if (channelsOk) {
      channelClass = "covers";
      channelSize = requestedChannels;
    } else if (orderedChannelNumbers.length > 0) {
      channelClass = "other";
      channelSize = orderedChannelNumbers[0];
    } else if (declaredRanges.length > 0) {
      channelClass = "other";
      const [lo, hi] = declaredRanges[0];
      channelSize = requestedChannels > hi ? hi : lo;
    } else {
      channelClass = "undeclared";
      channelSize = null;
    }
    track(channelsOk, L.channels, channelsOk, true);
  }
  let solarOk = false;
  if (attrs.solar) {
    solarOk = SOLAR_RE.test(fullText);
    track(solarOk, L.solar, SOLAR_RE.test(nameText), true);
  }
  let batteryOk = false;
  if (attrs.batteryPowered) {
    batteryOk = /bater|battery/.test(fullText);
    track(batteryOk, L.batteryPowered, /bater|battery/.test(nameText), true);
  }
  let powerBackupOk = false;
  if (attrs.powerBackup) {
    // La validación DURA exige que el NOMBRE declare el respaldo:
    // con la ficha entera, el kit de alarma AX PRO «validaba» como
    // UPS porque su hub trae batería de respaldo en las
    // especificaciones, y el chat lo presentaba como el UPS
    // verificado (fallo en vivo 2026-12-06). La mención en la ficha
    // sigue sumando el punto blando; el nombre manda en lo duro.
    const backupInName = POWER_BACKUP_RE.test(nameText);
    powerBackupOk = backupInName;
    track(
      POWER_BACKUP_RE.test(fullText),
      L.powerBackup,
      backupInName,
      true,
    );
  }
  let bulkCableOk = false;
  if (attrs.bulkCable) {
    // A granel de verdad: el registro documenta la medida o la
    // presentación de rollo Y el producto ES un cable (la palabra
    // en su nombre), no un equipo que menciona un rollo de pasada.
    bulkCableOk = BULK_CABLE_RE.test(fullText) && /cable/.test(nameText);
    track(bulkCableOk, L.bulkCable, BULK_CABLE_RE.test(nameText), true);
  }
  // Clases-sustantivo: el producto ES la clase pedida solo si su
  // NOMBRE la declara y no es un equipo de otra familia que la
  // menciona («NVR … (Hard Drive Optional)» no es un disco; la
  // caja de almacenamiento empresarial tampoco se nombra «disco
  // duro» y queda fuera: para un disco suelto no es la respuesta).
  let storageOk = false;
  if (attrs.storageDevice) {
    // La mención NEGADA no cuenta: la caja SMBOX01-R-US declara
    // «No Hard Drive» en su nombre inglés y validaba como disco.
    storageOk =
      /\bdiscos?\s+duros?\b|\bhard\s+drives?\b|purple|skyhawk/.test(nameText) &&
      !/no hard drive|sin disco|no hdd|without (a )?hard drive|hard drive optional|disco opcional/.test(
        nameText,
      ) &&
      !/\bnvr\b|\bdvr\b|\bxvr\b|\bkit\b/.test(nameText);
    track(storageOk, L.storageDevice, storageOk, true);
  }
  let powerOk = false;
  if (attrs.powerDevice) {
    // El nombre manda, pero no basta: el registro del teclado
    // OCB-DS-1005KI se llama «Fuente de poder» por error del
    // catálogo y su propia descripción declara lo que es (teclas
    // de control, joystick, «funcionamiento del teclado»). Un
    // producto cuya descripción lo declara teclado/controlador
    // NO es una fuente aunque su nombre lo diga: la función que
    // el propio registro declara manda sobre el título.
    const nameAndDescText = scoringText(
      [
        row.name,
        row.name_en ?? "",
        plainTextFromHtml(row.description ?? ""),
        plainTextFromHtml(row.description_en ?? ""),
      ].join(" "),
    );
    const declaresKeyboard =
      /joystick|funcionamiento del teclado|teclado de control|keyboard controller|\bkeyboard\b/.test(
        nameAndDescText,
      );
    powerOk =
      /fuente|power supply|transformador|transformer/.test(nameText) &&
      !declaresKeyboard;
    track(powerOk, L.powerDevice, powerOk, true);
  }
  let networkOk = false;
  if (attrs.networkDevice) {
    networkOk = /switch|router|access point|patch panel/.test(nameText);
    track(networkOk, L.networkDevice, networkOk, true);
  }
  let biometricOk = false;
  if (attrs.biometric) {
    biometricOk = /huella|fingerprint|biometrico|biometric/.test(nameText);
    track(biometricOk, L.biometric, biometricOk, true);
  }
  let photocellOk = false;
  if (attrs.photocell) {
    photocellOk = /fotocelda|fotocelula|photocell/.test(nameText);
    track(photocellOk, L.photocell, photocellOk, true);
  }
  let offlineOk = false;
  if (attrs.offlineCapable) {
    // «Sin internet» real = conexión celular documentada (4G/LTE)
    // en el registro. Una cámara IP común también «funciona» sin
    // internet en red local, pero no es lo que el cliente pide:
    // pide verla sin internet, y eso solo lo da el celular.
    offlineOk = /\b4g\b|\blte\b|celular|cellular/.test(fullText);
    track(
      offlineOk,
      L.offlineCapable,
      /\b4g\b|\blte\b|celular|cellular/.test(nameText),
      true,
    );
  }
  if (attrs.poe) {
    const poeOk = /\bpoe\b/.test(fullText) && !/no poe|sin poe|non poe/.test(nameText);
    track(poeOk, L.poe, /\bpoe\b/.test(nameText), true);
  }
  let technologyOk = false;
  if (attrs.technology) {
    technologyOk =
      technology === attrs.technology || offlineCellularEvidence;
    track(
      technologyOk,
      L.technology,
      technologyOk && /\bip\b/.test(nameText),
      true,
    );
  }

  // Capacidad de carga (portones): cumple el operador cuya capacidad
  // declarada alcanza o supera lo pedido; entre los que cumplen manda
  // el más justo (menor exceso), no el más grande.
  let capacityDelta = 0;
  let capacityOk = false;
  if (attrs.capacityKg !== null) {
    const capable = extractKgValues(fullText).filter(
      (v) => v >= (attrs.capacityKg as number),
    );
    const ok = capable.length > 0;
    capacityOk = ok;
    capacityDelta = ok
      ? Math.min(...capable) - attrs.capacityKg
      : Number.POSITIVE_INFINITY;
    track(
      ok,
      locale === "en"
        ? `${attrs.capacityKg} kg capacity`
        : `capacidad de ${attrs.capacityKg} kg`,
      extractKgValues(nameText).includes(attrs.capacityKg),
      true,
    );
  }
  let gateTypeOk = false;
  if (attrs.gateType) {
    const typeRe = GATE_TYPE_RES[attrs.gateType];
    gateTypeOk = typeRe.test(fullText);
    track(
      gateTypeOk,
      attrs.gateType === "sliding"
        ? locale === "en"
          ? "sliding"
          : "corredera"
        : locale === "en"
          ? "swing"
          : "batiente",
      typeRe.test(nameText) || typeRe.test(typeText),
      true,
    );
  }

  // PUERTOS de red (pasada 2, 2026-12-15): el análogo a los
  // canales del grabador. Los conteos documentados se extraen
  // del nombre y la ficha con patrones estrictos: el número va
  // pegado a «puertos/ports» sin letra delante (el «45» de
  // «RJ45» no es un conteo), o es el extremo de un rango
  // «Port1-Port8», o el multiplicador de «8× 10/100…». Un switch
  // que documenta OTRO conteo no verifica el pedido, igual que
  // un grabador de 4 canales no verifica uno de 8.
  let portsOk = false;
  if (attrs.ports !== null) {
    const counts = new Set<number>();
    const addCount = (v: number) => {
      if (v >= 2 && v <= 48) counts.add(v);
    };
    for (const m of nameText.matchAll(
      /(?:^|[^\w])(\d{1,2})\s*-?\s*(?:puertos?|ports?)\b/g,
    )) {
      addCount(parseInt(m[1], 10));
    }
    const nameCounts = new Set(counts);
    for (const m of fullText.matchAll(
      /(?:^|[^\w])(\d{1,2})\s*-?\s*(?:puertos?|ports?)\b/g,
    )) {
      addCount(parseInt(m[1], 10));
    }
    for (const m of fullText.matchAll(
      /port\s*1\s*[-–]\s*port\s*(\d{1,2})\b/g,
    )) {
      addCount(parseInt(m[1], 10));
    }
    for (const m of fullText.matchAll(/(\d{1,2})\s*[x×]\s*10\/(?:100|1000)/g)) {
      addCount(parseInt(m[1], 10));
    }
    portsOk = counts.has(attrs.ports);
    track(
      portsOk,
      locale === "en" ? `${attrs.ports} ports` : `${attrs.ports} puertos`,
      nameCounts.has(attrs.ports),
      true,
    );
  }

  const familyNameMatch = !attrs.kind
    ? false
    : attrs.kind === "camera"
      ? /camara|camera/.test(nameText)
      : attrs.kind === "kit"
        ? /\bkit\b/.test(nameText)
        : attrs.kind === "nvr"
          ? /\bnvr\b/.test(nameText) || /network video recorder/.test(nameText)
          : attrs.kind === "dvr"
            ? /\bdvr\b|\bxvr\b/.test(nameText) ||
              /digital video recorder/.test(nameText)
            : attrs.kind === "recorder"
              ? /\bnvr\b|\bdvr\b|\bxvr\b/.test(nameText) ||
                /video recorder/.test(nameText)
              : attrs.kind === "gate"
                ? attrs.accessKind
                  ? isAccessProduct(attrs.accessKind, nameText)
                  : isGateProduct(nameText, "")
                : attrs.kind === "intercom"
                  ? INTERCOM_PRODUCT_RE.test(nameText)
                  : isAlarmProduct(nameText, "", attrs.alarmDevice);

  // Atributos duros: los que el cliente nombró como requisito y la
  // ficha verifica de forma binaria. Resolución y tecnología entran
  // en la misma precedencia dura que capacidad/canales/solar/UPS/
  // rollo (mandato de Jose, tercera ronda 2026-12-06): si el mejor
  // candidato los verifica contra su registro, la vía por atributos
  // manda y la respuesta no depende de la frase que el intérprete
  // emita ese turno — «5 no análoga» tras hablar de cámaras es
  // 5 MP + IP siempre, no una moneda al aire por sesión.
  const hardOk =
    (attrs.capacityKg === null || capacityOk) &&
    (attrs.channels === null || channelsOk) &&
    (attrs.ports === null || portsOk) &&
    (attrs.gateType === null || gateTypeOk) &&
    (!attrs.solar || solarOk) &&
    (!attrs.batteryPowered || batteryOk) &&
    (!attrs.powerBackup || powerBackupOk) &&
    (!attrs.bulkCable || bulkCableOk) &&
    (!attrs.storageDevice || storageOk) &&
    (!attrs.powerDevice || powerOk) &&
    (!attrs.networkDevice || networkOk) &&
    (!attrs.biometric || biometricOk) &&
    (!attrs.photocell || photocellOk) &&
    (!attrs.offlineCapable || offlineOk) &&
    (attrs.resolutionMp === null || resolutionOk) &&
    (attrs.technology === null || technologyOk);

  // AJUSTE AL ESCENARIO EXIGENTE (auditoría UX ronda 2): si el
  // cliente describió un área grande y/o de noche, la
  // recomendación se ordena por lo que ese escenario pide —
  // tecnología IP, resolución documentada y alcance infrarrojo
  // documentado — y no por el precio más bajo. Es solo un orden:
  // no filtra ningún producto ni afirma nada que la ficha no
  // documente.
  let scenarioFit = 0;
  if (attrs.demandingScenario) {
    if (technology === "ip") scenarioFit += 2;
    else if (technology === "analog") scenarioFit -= 1;
    const nameMp = extractMpNumbers(nameText);
    const maxMp =
      nameMp.length > 0
        ? Math.max(...nameMp)
        : Math.max(0, ...extractMpNumbers(fullText));
    if (maxMp >= 8) scenarioFit += 2;
    else if (maxMp >= 5) scenarioFit += 1.5;
    else if (maxMp >= 4) scenarioFit += 1;
    const irMeters = extractIrMeters(fullText);
    if (irMeters >= 50) scenarioFit += 1.5;
    else if (irMeters >= 30) scenarioFit += 1;
    else if (irMeters >= 20) scenarioFit += 0.5;
    if (/varifocal|motorizad|motorized/.test(nameText)) scenarioFit += 0.5;
  }

  const images = [...(row.product_images ?? [])].sort((a, b) => {
    if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
    return (a.sort_order ?? 0) - (b.sort_order ?? 0);
  });

  // Equipo completo frente a componente (videoporteros) y
  // núcleo del sistema (alarmas): señales de ORDEN solamente.
  const completeDevice =
    attrs.kind === "intercom"
      ? INTERCOM_DEVICE_RE.test(nameText) &&
        !INTERCOM_COMPONENT_RE.test(nameText)
      : attrs.accessKind === "barrier"
        ? isAccessProduct("barrier", nameText)
        : false;
  // Núcleo = el Hub EN SÍ, no un accesorio que lo nombra: la
  // fuente de alimentación «para Hub 2» calzaba la expresión de
  // hub y, por precio, lideraba el pedido genérico de alarma
  // por encima del Hub verdadero (pasada 2, 2026-12-15).
  const alarmCore =
    attrs.kind === "alarm" &&
    ALARM_DEVICE_PRODUCT_RES.hub.test(nameText) &&
    !ACCESSORY_HEAD_RE.test(nameText) &&
    !/fuente de alimentaci|power supply/.test(nameText);

  return {
    hardOk,
    scenarioFit,
    completeDevice,
    alarmCore,
    card: {
      id: row.id,
      name: storefrontLocalizedText(locale, row.name, row.name_en),
      sku: row.sku,
      brand: row.brands
        ? storefrontLocalizedText(locale, row.brands.name, row.brands.name_en)
        : "",
      price: row.price_client,
      url: `/products/${row.slug}`,
      imageUrl: images[0]?.url ?? null,
    },
    matched,
    missing,
    score: matched.length,
    nameHits,
    capacityDelta,
    familyNameMatch,
    primaryChannelExact,
    channelClass,
    channelSize,
  };
}

/**
 * REGLA DURA DE CANTIDAD DE CÁMARAS (Jose, cazada dos veces en
 * vivo el 2026-12-16: pidió un paquete de SEIS cámaras y la
 * primera tarjeta fue un kit de 4, el bundle Epcom
 * XR18/XE43D/WD23-GEN3, que ni siquiera declara su tamaño).
 * Cuando el cliente pide una cantidad N de cámaras (familia kit
 * con channels fijado, venga del mensaje o del historial):
 * 1. Si existe al menos un kit que ENTREGA N (fijo de N o
 *    configurable cuyo rango incluye N), las tarjetas son SOLO
 *    esos kits, exactos primero: los fijos de otro tamaño y los
 *    que no declaran tamaño quedan FUERA de la respuesta, no
 *    «después».
 * 2. Si ningún kit cubre N, se ofrecen solo los dos tamaños
 *    declarados más cercanos (el mayor por debajo y el menor
 *    por encima) y la nota ordena decirlo con claridad.
 * 3. Si ningún candidato declara tamaño, no hay base para
 *    filtrar y la lista queda como estaba.
 * Devuelve la lista filtrada y la nota para el encabezado del
 * contexto (null si la regla no aplica o no cambia nada).
 */
function applyCameraCountRule<T>(
  items: T[],
  get: (item: T) => ScoredProduct,
  attrs: DetectedAttributes,
  locale: Locale,
): { items: T[]; note: string | null } {
  if (attrs.channels === null || attrs.kind !== "kit") {
    return { items, note: null };
  }
  const n = attrs.channels;
  const covering = items.filter((item) => {
    const c = get(item).channelClass;
    return c === "exact" || c === "covers";
  });
  if (covering.length > 0) {
    const ordered = [
      ...covering.filter((item) => get(item).channelClass === "exact"),
      ...covering.filter((item) => get(item).channelClass === "covers"),
    ];
    return {
      items: ordered,
      note:
        locale === "en"
          ? `EXACT QUANTITY (hard rule): the customer asked for ${n} cameras and EVERY kit below delivers exactly ${n} cameras: the fixed ${n}-camera kits and the configurable ones, which are set to ${n} cameras on their own product page. Present the recommendation naming the quantity and how it is met (for a configurable kit, say "this kit is configured with the ${n} cameras you asked for"). Do NOT offer or mention kits of any other size.`
          : `CANTIDAD EXACTA (regla dura): el cliente pidió ${n} cámaras y TODOS los kits de abajo entregan exactamente ${n} cámaras: los fijos de ${n} y los configurables, que se configuran a ${n} cámaras en su propia ficha. Presenta la recomendación nombrando la cantidad y cómo se cumple (en un kit configurable, di «este kit se configura con las ${n} cámaras que pides»). NO ofrezcas ni menciones kits de otro tamaño.`,
    };
  }
  const declared = items.filter(
    (item) =>
      get(item).channelClass === "other" && get(item).channelSize !== null,
  );
  if (declared.length > 0) {
    const sizes = declared.map((item) => get(item).channelSize as number);
    const below = sizes.filter((s) => s < n).sort((a, b) => b - a)[0];
    const above = sizes.filter((s) => s > n).sort((a, b) => a - b)[0];
    const nearest = new Set<number>();
    if (below !== undefined) nearest.add(below);
    if (above !== undefined) nearest.add(above);
    const kept = declared.filter((item) =>
      nearest.has(get(item).channelSize as number),
    );
    const parts: string[] = [];
    if (below !== undefined)
      parts.push(
        locale === "en" ? `the ${below}-camera kit` : `el kit de ${below} cámaras`,
      );
    if (above !== undefined)
      parts.push(
        locale === "en" ? `the ${above}-camera kit` : `el kit de ${above} cámaras`,
      );
    return {
      items: kept,
      note:
        locale === "en"
          ? `NO EXACT KIT (hard rule): the catalog has NO kit of exactly ${n} cameras. The closest options are ${parts.join(" and ")}. Say it clearly ("we don't have an exact ${n}-camera kit; the closest are…") and NEVER present a kit of another size as if it were the ${n}-camera kit asked for.`
          : `SIN KIT EXACTO (regla dura): el catálogo NO tiene un kit de exactamente ${n} cámaras. Lo más cercano es ${parts.join(" y ")}. Dilo con claridad («no tenemos un kit de ${n} exacto; lo más cercano es…») y NUNCA presentes un kit de otro tamaño como si fuera el de ${n} que pidió.`,
    };
  }
  return { items, note: null };
}

// Palabras que nombran la FAMILIA pedida, no un producto
// concreto: en el rescate por nombre de attributeSearch no
// pueden empujar a un producto solo porque su nombre lleva la
// palabra de la familia (el repetidor «...para Sistema de
// Alarma AX PRO» lideraba el pedido genérico de alarma por
// encima del Hub, porque «alarma» aparece en pocos nombres y
// el IDF lo premiaba como si nombrara un producto: pasada 2).
const KIND_GENERIC_WORDS: Record<string, string[]> = {
  camera: ["camara", "camaras", "camera", "cameras"],
  alarm: ["alarma", "alarmas", "alarm", "alarms"],
  kit: ["kit", "kits"],
  nvr: ["nvr", "grabador", "grabadora", "grabadores", "recorder"],
  dvr: ["dvr", "xvr", "grabador", "grabadora", "grabadores", "recorder"],
  recorder: ["nvr", "dvr", "xvr", "grabador", "grabadora", "recorder"],
  intercom: ["videoportero", "videoporteros", "intercom", "intercomunicador"],
  gate: ["porton", "portones", "gate", "opener", "barrera", "barrier"],
  access: ["lector", "reader"],
};

async function attributeSearch(
  attrs: DetectedAttributes,
  locale: Locale,
  messageWords: string[] = [],
  precomputedPoolIds?: Set<string>,
): Promise<ChatCatalogContext | null> {
  const softCount =
    (attrs.resolutionMp !== null ? 1 : 0) +
    (attrs.colorNight ? 1 : 0) +
    (attrs.audio ? 1 : 0) +
    (attrs.autoTracking ? 1 : 0) +
    (attrs.solar ? 1 : 0) +
    (attrs.batteryPowered ? 1 : 0) +
    (attrs.powerBackup ? 1 : 0) +
    (attrs.bulkCable ? 1 : 0) +
    (attrs.storageDevice ? 1 : 0) +
    (attrs.powerDevice ? 1 : 0) +
    (attrs.networkDevice ? 1 : 0) +
    (attrs.biometric ? 1 : 0) +
    (attrs.photocell ? 1 : 0) +
    (attrs.offlineCapable ? 1 : 0) +
    (attrs.format ? 1 : 0) +
    (attrs.channels !== null ? 1 : 0) +
    (attrs.ports !== null ? 1 : 0) +
    (attrs.poe ? 1 : 0) +
    (attrs.technology ? 1 : 0) +
    (attrs.capacityKg !== null ? 1 : 0) +
    (attrs.gateType ? 1 : 0);

  const poolIds = precomputedPoolIds ?? (await fetchEvidenceIds(attrs));
  if (poolIds.size === 0) return null;

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("products")
    .select(POOL_SELECT)
    .eq("active", true)
    .in("id", [...poolIds]);
  if (error || !data) {
    if (error) console.error("[chat] fallo cargando el pool por atributos:", error);
    return null;
  }

  const poolRows = data as unknown as PoolRow[];
  await attachAccessoryNames(poolRows);

  // Rescate por nombre, solo cuando no se pidió ningún atributo de
  // detalle: las palabras del propio mensaje del cliente que aparecen
  // en el nombre de POCOS productos del pool son evidencia
  // determinista de qué producto nombra («hub» nombra a los Hub entre
  // las 102 alarmas Ajax); las que aparecen en casi todos los nombres
  // (la marca, «alarma») pesan ~0 por IDF y no mueven el orden. Sin
  // esta señal, una familia genérica se ordenaba solo por precio y el
  // producto nombrado quedaba enterrado.
  const rescueWords =
    softCount === 0
      ? [...new Set(messageWords)].filter(
          (w) =>
            !(
              attrs.kind &&
              (KIND_GENERIC_WORDS[attrs.kind] ?? []).includes(w)
            ),
        )
      : [];
  const nameTextByRow = new Map<string, string>();
  const wordIdf = new Map<string, number>();
  if (rescueWords.length > 0) {
    for (const row of poolRows) {
      nameTextByRow.set(
        row.id,
        scoringText(`${row.name} ${row.name_en ?? ""}`),
      );
    }
    for (const word of rescueWords) {
      let df = 0;
      for (const text of nameTextByRow.values()) {
        if (text.includes(word)) df += 1;
      }
      if (df > 0) {
        wordIdf.set(word, Math.log((poolRows.length + 1) / (df + 1)) + 0.1);
      }
    }
  }
  const rescueOf = (row: PoolRow): number => {
    if (wordIdf.size === 0) return 0;
    const text = nameTextByRow.get(row.id) ?? "";
    let total = 0;
    for (const [word, idf] of wordIdf) {
      if (text.includes(word)) total += idf;
    }
    return total;
  };

  type AttrScored = { result: ScoredProduct; rescue: number };
  const scored: AttrScored[] = [];
  for (const row of poolRows) {
    const result = scoreRow(row, attrs, locale);
    if (!result) continue;
    // Con atributos de detalle pedidos, un producto que no cumple ninguno
    // no es una alternativa real: fuera.
    if (softCount > 0 && result.score === 0) continue;
    scored.push({ result, rescue: rescueOf(row) });
  }
  if (scored.length === 0) return null;

  // Escenario exigente de cámaras (auditoría UX ronda 2): la
  // pregunta es una recomendación para un uso («parqueo grande de
  // noche»), no la búsqueda de un producto nombrado: el ajuste al
  // escenario ordena tras el cumplimiento duro y el rescate por
  // nombre pasa a desempatar. Sin escenario, el orden es el de
  // siempre, término a término.
  const scenarioActive = attrs.demandingScenario && attrs.kind === "camera";
  scored.sort(
    (a, b) =>
      (scenarioActive ? 0 : b.rescue - a.rescue) ||
      // Quien cumple los atributos duros pedidos va primero: entre
      // los operadores que «mueven» 400 kg y los que solo mencionan
      // la corredera, manda el que la ficha verifica capaz.
      Number(b.result.hardOk) - Number(a.result.hardOk) ||
      // El conteo pedido como capacidad PRINCIPAL del producto va
      // antes que el mismo conteo mencionado de paso (el híbrido de
      // 16 canales «+ 4 IP» no es el DVR de 4 que el cliente pidió).
      Number(b.result.primaryChannelExact) -
        Number(a.result.primaryChannelExact) ||
      // Pedido genérico de alarma (sin dispositivo nombrado): el
      // Hub/panel es el cerebro del sistema y lidera; sensores,
      // repetidores y demás van después (pasada 2, 2026-12-15).
      (attrs.kind === "alarm" && !attrs.alarmDevice
        ? Number(b.result.alarmCore) - Number(a.result.alarmCore)
        : 0) ||
      // Videoporteros: el equipo completo antes que los
      // componentes sueltos de la misma familia (pasada 2).
      Number(b.result.completeDevice) - Number(a.result.completeDevice) ||
      (scenarioActive ? b.result.scenarioFit - a.result.scenarioFit : 0) ||
      b.result.score - a.result.score ||
      (scenarioActive ? b.rescue - a.rescue : 0) ||
      a.result.capacityDelta - b.result.capacityDelta ||
      Number(b.result.familyNameMatch) - Number(a.result.familyNameMatch) ||
      b.result.nameHits - a.result.nameHits ||
      a.result.card.price - b.result.card.price,
  );
  // REGLA DURA DE CANTIDAD (Jose, dos veces en vivo el
  // 2026-12-16): con una cantidad de cámaras pedida, el filtro
  // de tamaño manda sobre TODO el orden anterior: si hay kit
  // que entrega la cantidad, solo esos kits son tarjetas.
  const countRule = applyCameraCountRule(scored, (s) => s.result, attrs, locale);
  const finalScored = countRule.items;
  const topRescue = finalScored[0]?.rescue ?? 0;
  const topHardOk = finalScored[0]?.result.hardOk ?? false;
  const top = finalScored.slice(0, MAX_CARDS).map((s) => s.result);
  const cards = top.map((s) => s.card);
  // Configuración exacta de los kits (defectos 2026-12-17): el
  // precio de cada tarjeta configurable pasa a ser el de la
  // configuración pedida (cámaras y disco) ANTES de construir el
  // listado y las fichas que ve el modelo.
  const kitConfigNotes = await resolveKitConfigurations(
    cards,
    attrs.channels,
    attrs.kitDisk,
    locale,
  );

  const requested: string[] = [];
  if (attrs.brandLabels.length > 0) requested.push(attrs.brandLabels.join(" / "));
  if (attrs.resolutionMp !== null) requested.push(`${attrs.resolutionMp} MP`);
  if (attrs.colorNight)
    requested.push(locale === "en" ? "color night vision" : "visión nocturna a color");
  if (attrs.audio) requested.push(locale === "en" ? "audio" : "audio/micrófono");
  if (attrs.autoTracking)
    requested.push(
      locale === "en" ? "auto tracking" : "auto tracking (seguimiento automático)",
    );
  if (attrs.solar)
    requested.push(locale === "en" ? "solar power" : "energía solar");
  if (attrs.batteryPowered)
    requested.push(locale === "en" ? "battery powered" : "alimentación a batería");
  if (attrs.powerBackup)
    requested.push(locale === "en" ? "battery backup (UPS)" : "respaldo de energía (UPS)");
  if (attrs.bulkCable)
    requested.push(locale === "en" ? "bulk cable (roll)" : "cable por rollo/bobina");
  if (attrs.storageDevice)
    requested.push(locale === "en" ? "hard drive" : "disco duro");
  if (attrs.powerDevice)
    requested.push(
      locale === "en" ? "power supply / transformer" : "fuente de poder / transformador",
    );
  if (attrs.biometric)
    requested.push(locale === "en" ? "fingerprint / biometric" : "huella / biométrico");
  if (attrs.networkDevice)
    requested.push(
      locale === "en" ? "network device (switch/router)" : "equipo de red (switch/router)",
    );
  if (attrs.accessKind)
    requested.push(
      locale === "en"
        ? {
            barrier: "vehicle barrier (barrier operator)",
            "barrier-arm": "barrier arm / boom",
            "barrier-panel": "barrier control panel",
            turnstile: "turnstile",
            bollard: "bollard",
            "parking-saver": "parking saver (UNIPARK)",
          }[attrs.accessKind]
        : {
            barrier: "barrera vehicular (operador de barrera)",
            "barrier-arm": "brazo/pluma de barrera",
            "barrier-panel": "panel de control de barrera",
            turnstile: "torniquete",
            bollard: "bolardo",
            "parking-saver": "salva-plazas (UNIPARK)",
          }[attrs.accessKind],
    );
  if (attrs.photocell)
    requested.push(locale === "en" ? "photocell" : "fotocelda");
  if (attrs.offlineCapable)
    requested.push(
      locale === "en"
        ? "works without internet (cellular 4G/LTE)"
        : "funciona sin internet (celular 4G/LTE)",
    );
  if (attrs.format) requested.push(attrs.format);
  if (attrs.channels !== null)
    // Para un KIT la cantidad son CÁMARAS incluidas, no «canales»
    // a secas: la etiqueta ambigua era el defecto 2026-12-17.
    requested.push(
      attrs.kind === "kit"
        ? locale === "en"
          ? `kit with ${attrs.channels} cameras`
          : `kit de ${attrs.channels} cámaras`
        : locale === "en"
          ? `${attrs.channels} channels`
          : `${attrs.channels} canales`,
    );
  if (attrs.ports !== null)
    requested.push(
      locale === "en" ? `${attrs.ports} ports` : `${attrs.ports} puertos`,
    );
  if (attrs.poe) requested.push("PoE");
  if (attrs.technology === "ip") requested.push("IP");
  if (attrs.technology === "analog")
    requested.push(locale === "en" ? "analog (Turbo HD)" : "análoga (Turbo HD)");
  if (attrs.kind === "nvr")
    requested.push(
      locale === "en" ? "NVR (network video recorder)" : "grabador NVR (de red)",
    );
  if (attrs.kind === "dvr")
    requested.push(
      locale === "en"
        ? "DVR/XVR (analog recorder)"
        : "grabador DVR/XVR (análogo)",
    );
  if (attrs.kind === "recorder")
    requested.push(
      locale === "en" ? "video recorder (NVR/DVR)" : "grabador (NVR/DVR)",
    );
  if (attrs.kind === "gate" && !attrs.accessKind && !attrs.photocell)
    requested.push(
      locale === "en"
        ? "electric gate motor/operator"
        : "motor/operador para portón eléctrico",
    );
  if (attrs.kind === "intercom")
    requested.push(
      locale === "en"
        ? "video door phone / intercom"
        : "video portero / intercomunicador",
    );
  if (attrs.kind === "alarm")
    requested.push(
      attrs.alarmDevice
        ? ALARM_DEVICE_LABELS[attrs.alarmDevice]
        : locale === "en"
          ? "alarm system / alarm sensors"
          : "alarma / sensores de alarma",
    );
  if (attrs.gateType === "sliding")
    requested.push(locale === "en" ? "sliding" : "corredera");
  if (attrs.gateType === "swing")
    requested.push(locale === "en" ? "swing" : "batiente");
  if (attrs.capacityKg !== null) requested.push(`${attrs.capacityKg} kg`);

  const bestScore = top[0]?.score ?? 0;
  const headerLines = [
    `ATRIBUTOS QUE PIDIÓ EL CLIENTE: ${requested.join(", ")}.`,
    "Es el pedido ACTUAL del cliente y SUSTITUYE lo que haya pedido en turnos anteriores (si antes pidió otra tecnología, otra resolución u otra marca, eso ya no es lo que busca): presenta estos productos como la respuesta a lo que pide AHORA, sin decir que no tienes lo que pidió antes ni lo que pide ahora.",
    ...(scenarioActive
      ? [
          locale === "en"
            ? "CUSTOMER SCENARIO: a large area and/or nighttime use (parking lot, warehouse, yard...). The options above were ordered for that scenario: IP cameras with higher documented resolution and infrared range first, because a large area at night needs coverage and detail, not the cheapest camera. Recommend along those lines and say why; do not present the lowest-priced option as the recommendation for that use."
            : "ESCENARIO DEL CLIENTE: un área grande y/o uso de noche (parqueo, bodega, patio…). Las opciones de arriba se ordenaron para ese escenario: cámaras IP de mayor resolución y alcance infrarrojo documentados primero, porque un área grande de noche necesita cobertura y detalle, no la cámara más barata. Recomienda en esa línea y di por qué; no presentes la opción más económica como la recomendada para ese uso.",
        ]
      : []),
    ...(attrs.interpretedFamily
      ? [
          locale === "en"
            ? "NOTE: the customer named the product colloquially (for example “server” meaning the recorder). The products below ARE what they asked for, under their technical catalog name: present them as the direct answer to their request, NOT as “close alternatives”, and do not say you don't have what they asked for."
            : "OJO: el cliente nombró el producto en lenguaje coloquial (por ejemplo «servidor» por el grabador). Los productos de abajo SON el producto que pidió, con su nombre técnico de catálogo: preséntalos como la respuesta directa a su pedido, NO como «alternativas cercanas» ni digas que no tienes lo que pidió.",
        ]
      : []),
    ...(attrs.cameraCountAmbiguous && attrs.channels !== null
      ? [
          locale === "en"
            ? `NOTE: the customer mentioned the number ${attrs.channels} together with cameras without making fully clear whether it is the NUMBER of cameras or a resolution. The kits below are for that NUMBER of cameras: present the kit for that quantity FIRST, and briefly ASK whether they also want a specific resolution (megapixels). Do NOT present that number as megapixels.`
            : `OJO: el cliente mencionó el número ${attrs.channels} junto a las cámaras sin dejar del todo claro si es la CANTIDAD de cámaras o una resolución. Los kits de abajo son para esa CANTIDAD de cámaras: presenta primero el kit de esa cantidad y pregúntale en breve si además quiere una resolución concreta (megapíxeles). NO presentes ese número como megapíxeles.`,
        ]
      : []),
    ...(countRule.note ? [countRule.note] : []),
    ...kitConfigNotes,
    ...(attrs.excludedBrandLabels.length > 0
      ? [
          `MARCA EXCLUIDA POR EL CLIENTE: ${attrs.excludedBrandLabels.join(" / ")}. No presentes ni menciones productos de esa marca como opción.`,
        ]
      : []),
    ...(softCount > 0 && bestScore < softCount
      ? [
          "IMPORTANTE: ningún producto del catálogo cumple TODOS los atributos a la vez. Los productos de abajo son las alternativas REALES más cercanas: presenta las mejores opciones y di con honestidad qué cumple y qué NO cumple cada una (según las anotaciones «Cumple / No consta»). NO digas que no hay productos ni que no tienes información.",
        ]
      : []),
  ];

  // Fichas en paralelo, en el orden de las tarjetas (latencia 2026-12-15).
  const detailTexts = (
    await Promise.all(
      cards
        .slice(0, MAX_CONTEXT_PRODUCTS)
        .map((card) => productDetailText(card, locale)),
    )
  ).filter((text) => text.length > 0);

  const listing = top
    .map((s) => {
      const notes: string[] = [];
      if (s.matched.length > 0) notes.push(`Cumple: ${s.matched.join(", ")}`);
      if (s.missing.length > 0) notes.push(`No consta: ${s.missing.join(", ")}`);
      return `- ${s.card.name} (SKU ${s.card.sku}, ${s.card.brand}) — precio $${s.card.price.toFixed(2)}${kitConfigLabel(s.card, locale)} — ${s.card.url}${notes.length ? ` [${notes.join(" · ")}]` : ""}`;
    })
    .join("\n");

  const contextText = [
    ...headerLines,
    "PRODUCTOS DEL CATÁLOGO QUE MEJOR CUMPLEN LO PEDIDO (datos reales, precios):",
    listing,
    ...(detailTexts.length
      ? ["", "FICHAS DE LOS PRIMEROS RESULTADOS:", ...detailTexts]
      : []),
  ].join("\n");

  return {
    cards,
    contextText,
    kitConfigCard: cards.find((c) => c.config),
    topScore: bestScore,
    topRescue,
    topHardOk,
    topFullMatch: softCount > 0 && bestScore >= softCount,
    interpretedFamily: attrs.interpretedFamily,
    familyVerified:
      attrs.alarmDevice !== null ||
      attrs.kind === "alarm" ||
      attrs.kind === "gate" ||
      attrs.kind === "intercom" ||
      attrs.kind === "kit" ||
      // Cámara también: scoreRow filtra la familia por
      // construcción (nombre/tipo de cámara, fuera intercom,
      // grabadores y accesorios de montaje). Sin la marca, el
      // modelo abría con «No tenemos cámaras de vigilancia
      // específicamente…» ENSEÑANDO cámaras reales debajo
      // (en vivo, 2026-12-12).
      attrs.kind === "camera" ||
      attrs.kind === "nvr" ||
      attrs.kind === "dvr" ||
      attrs.kind === "recorder",
  };
}

/**
 * ¿El concepto aparece en el texto? Con tolerancia morfológica
 * general del español: la flexión de plural no puede decidir una
 * búsqueda («fuga de agua» del cliente contra «fugas de agua» del
 * registro, «sensor» contra «sensores»). Cada palabra del concepto
 * admite su variante con/sin -s (y -es en palabras largas). Un
 * concepto de una sola palabra corta exige frontera de palabra:
 * como subcadena libre, «agua» validaba un «viertaaguas» de chapa.
 */
function conceptMatchesText(concept: string, text: string): boolean {
  const tokens = concept.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  const tokenPattern = (tok: string): string => {
    const esc = tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (tok.length <= 3) return esc;
    if (tok.length > 4 && tok.endsWith("es")) {
      return `${esc.slice(0, -2)}(e?s)?`;
    }
    if (tok.endsWith("s")) return `${esc.slice(0, -1)}s?`;
    return `${esc}s?`;
  };
  const pattern = tokens.map(tokenPattern).join("\\s+");
  const re = new RegExp(
    tokens.length === 1 && tokens[0].length <= 5
      ? `\\b${pattern}\\b`
      : pattern,
  );
  return re.test(text);
}

/** Textos de un registro para validar conceptos (nombre+tipo y completo). */
function rowConceptTexts(row: PoolRow): {
  nameText: string;
  typeText: string;
  nameTypeText: string;
  fullText: string;
} {
  const nameText = scoringText(`${row.name} ${row.name_en ?? ""}`);
  const typeText = scoringText(
    `${row.brand_types?.name ?? ""} ${row.brand_types?.name_en ?? ""}`,
  );
  const nameTypeText = `${nameText} ${typeText}`;
  // El registro probatorio de un producto es SU nombre, SU descripción
  // y SU ficha. Los nombres de sus accesorios compatibles NO son
  // evidencia de lo que el producto es (un hub que lista «SpaceControl»
  // entre sus accesorios no es un control remoto).
  const fullText = scoringText(
    [
      row.name,
      row.name_en ?? "",
      plainTextFromHtml(row.description ?? ""),
      plainTextFromHtml(row.description_en ?? ""),
      plainTextFromHtml(row.specifications ?? ""),
      plainTextFromHtml(row.specifications_en ?? ""),
    ].join(" "),
  );
  return { nameText, typeText, nameTypeText, fullText };
}

/**
 * Cabeza de ACCESORIO en el nombre (placa frontal, soporte, holder…):
 * un accesorio DE un dispositivo no ES el dispositivo; si el cliente
 * pide la sirena, la placa frontal de la sirena va detrás de las
 * sirenas de verdad en el orden, nunca delante.
 */
const ACCESSORY_HEAD_RE =
  /^(placa|soporte|base|montaje|bracket|holder|carcasa|tapa|cover|plate|funda|frontal)\b/;

/**
 * Búsqueda por CONCEPTOS interpretados: el significado de lo pedido lo
 * resolvió la interpretación (lib/chat/intent.ts) y aquí se valida
 * contra el catálogo real. Un candidato es válido si algún concepto
 * aparece en su nombre o en su tipo de catálogo (evidencia fuerte), o
 * si al menos dos conceptos distintos aparecen en su registro completo
 * (evidencia corroborada: el atributo que solo vive en la ficha, como
 * el auto tracking). Los filtros duros de siempre (marca pedida,
 * marca excluida, familia detectada en el turno) se aplican igual vía
 * scoreRow: la interpretación propone, la base de datos dispone.
 */
async function conceptSearch(
  attrs: DetectedAttributes,
  intent: ChatIntent,
  locale: Locale,
  precomputedEvidenceIds?: Set<string>,
): Promise<ChatCatalogContext | null> {
  // Regla del turno actual: si el mensaje de AHORA entra en la familia
  // de alarmas sin nombrar dispositivo, el dispositivo heredado del
  // turno anterior queda sin efecto («y de humo» tras hablar de
  // contactos cambia el dispositivo; no lo repite). Los conceptos
  // interpretados arbitran qué dispositivo se busca en este turno.
  const effectiveAttrs: DetectedAttributes =
    attrs.currentKind === "alarm" &&
    attrs.currentAlarmDevice === null &&
    attrs.alarmDevice !== null
      ? { ...attrs, alarmDevice: null }
      : attrs;

  // Independientes entre sí: en paralelo (latencia 2026-12-15).
  // La evidencia se reutiliza cuando el llamador la precalculó
  // para los MISMOS atributos (la vista semántica, que cambia la
  // familia, siempre calcula la suya).
  const [conceptIds, evidenceIds] = await Promise.all([
    fetchConceptIds(intent.concepts, effectiveAttrs),
    precomputedEvidenceIds && effectiveAttrs === attrs
      ? Promise.resolve(precomputedEvidenceIds)
      : fetchEvidenceIds(effectiveAttrs),
  ]);
  const poolIds = new Set<string>();
  for (const id of conceptIds) {
    if (poolIds.size >= MAX_POOL_IDS) break;
    poolIds.add(id);
  }
  for (const id of evidenceIds) {
    if (poolIds.size >= MAX_POOL_IDS + 60) break;
    poolIds.add(id);
  }
  if (poolIds.size === 0) return null;

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("products")
    .select(POOL_SELECT)
    .eq("active", true)
    .in("id", [...poolIds]);
  if (error || !data) {
    if (error) console.error("[chat] fallo cargando el pool por conceptos:", error);
    return null;
  }
  const poolRows = data as unknown as PoolRow[];
  await attachAccessoryNames(poolRows);

  // Conceptos que solo repiten lo que la capa determinista YA filtró
  // (la marca pedida, la palabra de la familia) no son evidencia: el
  // intérprete a veces los emite («ajax», «alarma») y, como calzan en
  // el nombre o el tipo de TODOS los productos del pool, validaban a
  // la familia entera por nombre y enterraban al producto pedido.
  const kindWords: Record<string, string[]> = {
    alarm: ["alarma", "alarmas", "alarm"],
    camera: ["camara", "camaras", "camera", "cameras"],
    nvr: ["nvr", "grabador", "grabadores"],
    dvr: ["dvr", "xvr", "grabador", "grabadores"],
    recorder: ["nvr", "dvr", "xvr", "grabador", "grabadores", "recorder"],
    kit: ["kit", "kits"],
    gate: ["porton", "portones", "gate"],
    intercom: ["videoportero", "videoporteros", "intercom"],
  };
  const nonEvidence = new Set<string>([
    ...effectiveAttrs.brandLabels.map((l) => scoringText(l)),
    ...effectiveAttrs.excludedBrandLabels.map((l) => scoringText(l)),
    ...(effectiveAttrs.kind ? (kindWords[effectiveAttrs.kind] ?? []) : []),
  ]);
  // Higiene de conceptos: el intérprete a veces devuelve fragmentos
  // de la frase del cliente («con camara», «frente de casa») o la
  // marca pegada a la frase («repetidor ajax»): como conceptos de
  // búsqueda son ruido — el fragmento calza en nombres ajenos («con
  // camaras» validaba cada kit) y la marca dentro de la frase no
  // encuentra nada. Se quitan las palabras de marca de cada frase y
  // se descartan los conceptos sin ninguna palabra de contenido.
  const brandTokens = new Set(
    [...effectiveAttrs.brandLabels, ...effectiveAttrs.excludedBrandLabels]
      .flatMap((l) => scoringText(l).split(/\s+/))
      .filter(Boolean),
  );
  const GENERIC_TOKENS = new Set([
    "de", "la", "el", "en", "con", "para", "por", "un", "una", "unos",
    "unas", "del", "los", "las", "y", "o", "a", "al", "mi", "su",
    "casa", "frente", "que", "se", "lo", "es", "pa",
  ]);
  const STOP_FIRST = new Set([
    "con", "de", "del", "en", "para", "por", "a", "al", "conectar",
    "poner", "usar",
  ]);
  const concepts = intent.concepts
    .map((c) => scoringText(c))
    .map((c) =>
      c
        .split(/\s+/)
        .filter((t) => t && !brandTokens.has(t))
        .join(" ")
        .trim(),
    )
    .filter((c) => {
      if (c.length < 2 || nonEvidence.has(c)) return false;
      const tokens = c.split(/\s+/);
      if (STOP_FIRST.has(tokens[0])) return false;
      // Una frase no puede TERMINAR en palabra genérica («cable de»
      // calzaba en el nombre de cada «Cable de X» y validaba cables
      // ajenos como si nombraran el pedido).
      if (GENERIC_TOKENS.has(tokens[tokens.length - 1])) return false;
      return tokens.some((t) => !GENERIC_TOKENS.has(t));
    });
  if (concepts.length === 0) return null;

  // Red de seguridad semántica para consultas puramente descriptivas
  // («el sensor que avisa si entra agua»): cuando ninguna frase de
  // concepto calza exacta en el registro (el catálogo dice «fugas de
  // agua» y «water leak detector» con otra morfología), la cobertura
  // de PALABRAS de los conceptos, ponderada por rareza en el pool
  // (IDF), también valida: una palabra ubicua (detector, sensor) pesa
  // poco; una distintiva (fugas, leak, cristal) pesa mucho. Estos
  // candidatos van siempre detrás de los validados por frase.
  const TOKEN_STOPWORDS = new Set([
    "para", "con", "del", "los", "las", "una", "uno", "por", "sin",
    "de", "la", "el", "en",
  ]);
  const conceptTokens = [
    ...new Set(
      concepts
        .flatMap((c) => c.split(/\s+/))
        .filter((t) => t.length >= 4 && !TOKEN_STOPWORDS.has(t)),
    ),
  ];
  const rowTexts = poolRows.map((row) => rowConceptTexts(row));
  // Frases de plantilla: un concepto que aparece en el registro de
  // gran parte del pool no distingue un producto de otro («control
  // remoto y configuración» está en la descripción de cada sensor
  // Ajax; con él como corroboración, TODA la familia validaba para
  // «control remoto»). Esos conceptos corroboran solo acompañados.
  const conceptWeak = new Set<string>();
  if (poolRows.length >= 8) {
    for (const concept of concepts) {
      let df = 0;
      for (const texts of rowTexts) {
        if (conceptMatchesText(concept, texts.fullText)) df += 1;
      }
      if (df > poolRows.length * 0.4) conceptWeak.add(concept);
    }
  }
  const tokenIdf = new Map<string, number>();
  for (const token of conceptTokens) {
    let df = 0;
    for (const texts of rowTexts) {
      if (conceptMatchesText(token, texts.fullText)) df += 1;
    }
    tokenIdf.set(
      token,
      Math.log((poolRows.length + 1) / (df + 1)) + 0.3,
    );
  }

  type ConceptScored = {
    base: ScoredProduct;
    conceptScore: number;
    accessory: boolean;
    phraseValid: boolean;
    tokenScore: number;
    nameHits: number;
  };
  const scored: ConceptScored[] = [];
  const matchedConcepts = new Set<string>();
  poolRows.forEach((row, rowIdx) => {
    const base = scoreRow(row, effectiveAttrs, locale);
    if (!base) return;
    const { nameText, typeText, fullText } = rowTexts[rowIdx];
    let nameTypeHits = 0;
    let fullHits = 0;
    let strongFullHits = 0;
    const rowMatched: string[] = [];
    for (const concept of concepts) {
      // Evidencia fuerte: el concepto está en el NOMBRE del producto.
      // Que esté solo en el nombre del TIPO («Alarmas») no distingue
      // un producto de otro dentro del tipo: cuenta como mención en
      // el registro (corroboración), nunca como acierto de nombre —
      // si no, pedir «hub de alarma» validaba igual a cada sensor
      // del tipo Alarmas y el hub de verdad quedaba enterrado.
      if (conceptMatchesText(concept, nameText)) {
        nameTypeHits += 1;
        rowMatched.push(concept);
      } else if (
        conceptMatchesText(concept, typeText) ||
        conceptMatchesText(concept, fullText)
      ) {
        fullHits += 1;
        rowMatched.push(concept);
        if (!conceptWeak.has(concept)) strongFullHits += 1;
      }
    }
    // Validación por frase: evidencia fuerte (el concepto en el
    // NOMBRE) o corroborada en el registro: dos conceptos que no sean
    // de plantilla, o uno real acompañado por al menos dos menciones
    // más, o cuatro menciones en total.
    const phraseValid =
      nameTypeHits > 0 ||
      strongFullHits >= 2 ||
      (strongFullHits >= 1 && fullHits >= 3) ||
      fullHits >= 4;
    let tokenScore = 0;
    let matchedTokens = 0;
    let distinctiveMatched = 0;
    if (!phraseValid && conceptTokens.length >= 4) {
      for (const token of conceptTokens) {
        if (conceptMatchesText(token, fullText)) {
          matchedTokens += 1;
          const idf = tokenIdf.get(token) ?? 0;
          tokenScore += idf;
          if (idf >= 1.0) distinctiveMatched += 1;
        }
      }
    }
    // El rescate por cobertura exige además DOS palabras
    // DISTINTIVAS (raras en el pool, IDF alto) entre las
    // coincidentes: con solo palabras ubicuas, una cámara validaba
    // como «sensor de inundación» por su sensor CMOS y su
    // resistencia al agua. Las palabras que nombran lo pedido
    // (inundación, fuga, leak) son justamente las raras: si no
    // calzan en el registro, el producto no es lo pedido y el
    // rescate no lo salva.
    const tokenValid =
      matchedTokens >= 3 && tokenScore >= 3.2 && distinctiveMatched >= 2;
    if (!phraseValid && !tokenValid) return;
    for (const c of rowMatched) matchedConcepts.add(c);
    scored.push({
      base,
      // Cobertura del nombre: un producto cuyo nombre/tipo cubre DOS o
      // más conceptos (la línea comercial Y la función: «FireProtect»
      // + «Smoke») es la respuesta exacta. Las menciones en el
      // registro completo validan pero casi no ordenan (tope 1): una
      // ficha prolija que menciona el humo de pasada (un detector de
      // calor/CO) no puede enterrar al detector de humo cuyo nombre
      // lo declara, y el desempate fino lo hace familyNameMatch.
      conceptScore:
        nameTypeHits * 3 +
        (nameTypeHits >= 2 ? 2 : 0) +
        Math.min(fullHits, 1),
      accessory:
        ACCESSORY_HEAD_RE.test(scoringText(base.card.name)) ||
        isCameraAccessoryName(scoringText(base.card.name)) ||
        // Componente de intercomunicación (soporte, módulo,
        // marco…): la cabeza de accesorio clásica va anclada al
        // inicio del nombre y los nombres de CAME la llevan tras
        // la marca y el SKU («CAME 60020050 — Con soporte…»), así
        // que nunca calzaba y el componente lideraba el pedido
        // de un videoportero (pasada 2, 2026-12-15).
        (effectiveAttrs.kind === "intercom" &&
          !base.completeDevice &&
          INTERCOM_COMPONENT_RE.test(nameText)),
      phraseValid,
      tokenScore,
      nameHits: nameTypeHits,
    });
  });
  if (scored.length === 0) return null;
  const finalScored = scored;
  const scenarioActive =
    effectiveAttrs.demandingScenario && effectiveAttrs.kind === "camera";

  // Si el cliente no pidió un accesorio, los accesorios van detrás de
  // los dispositivos de verdad aunque su nombre acumule conceptos
  // (el «Holder para Button» no es el botón de pánico).
  const wantsAccessory = concepts.some((c) =>
    /soporte|base|montaje|holder|bracket|placa|mount/.test(c),
  );
  finalScored.sort(
    (a, b) =>
      (wantsAccessory
        ? 0
        : Number(a.accessory) - Number(b.accessory)) ||
      // Pedido genérico de alarma (sin dispositivo nombrado): el
      // Hub/panel lidera sobre sensores y repetidores AUNQUE el
      // repetidor valide por frase («...para Sistema de Alarma»)
      // y el Hub no: el núcleo del sistema ES la respuesta al
      // pedido genérico (pasada 2, 2026-12-15; misma regla que
      // en la vía por atributos, donde el rescate ya no premia
      // la palabra de la familia).
      (effectiveAttrs.kind === "alarm" && !effectiveAttrs.alarmDevice
        ? Number(b.base.alarmCore) - Number(a.base.alarmCore)
        : 0) ||
      // Los validados por frase siempre delante de los rescatados por
      // cobertura de palabras.
      Number(b.phraseValid) - Number(a.phraseValid) ||
      // La validación determinista de atributos duros manda sobre
      // la sopa de conceptos: sin este corte, el operador «de
      // portón» ganaba a la fotocelda pedida por cobertura de
      // tokens. Sin atributos duros pedidos, hardOk es vacuo en
      // todos y el criterio no mueve nada.
      Number(b.base.hardOk) - Number(a.base.hardOk) ||
      b.conceptScore - a.conceptScore ||
      b.tokenScore - a.tokenScore ||
      Number(b.base.primaryChannelExact) -
        Number(a.base.primaryChannelExact) ||
      b.base.score - a.base.score ||
      // Escenario exigente de cámaras (auditoría UX ronda 2):
      // entre candidatos que cubren igual los conceptos, manda el
      // ajuste al escenario (IP, resolución, alcance IR) sobre el
      // precio más bajo.
      (scenarioActive ? b.base.scenarioFit - a.base.scenarioFit : 0) ||
      Number(b.base.familyNameMatch) - Number(a.base.familyNameMatch) ||
      b.base.nameHits - a.base.nameHits ||
      a.base.card.price - b.base.card.price,
  );
  // REGLA DURA DE CANTIDAD (Jose, dos veces en vivo el
  // 2026-12-16): también en esta vía, con cantidad de cámaras
  // pedida solo quedan como tarjetas los kits que la entregan
  // (o los dos tamaños más cercanos si ninguno la entrega).
  const countRule = applyCameraCountRule(
    finalScored,
    (s) => s.base,
    effectiveAttrs,
    locale,
  );
  const top = countRule.items.slice(0, MAX_CARDS);
  const cards = top.map((s) => s.base.card);
  // Configuración exacta de los kits (defectos 2026-12-17), igual
  // que en la vía por atributos: precio de la configuración pedida.
  const kitConfigNotes = await resolveKitConfigurations(
    cards,
    effectiveAttrs.channels,
    effectiveAttrs.kitDisk,
    locale,
  );

  // Honestidad sobre lo no cubierto: un concepto pedido que no
  // aparece en el registro de NINGÚN candidato validado (la «huella
  // digital» en unas cerraduras que son de teclado) no puede
  // presentarse como cumplido: se avisa para que la respuesta lo
  // diga y ofrezca los productos solo como alternativas cercanas.
  // Solo conceptos cortos (≤3 palabras): una paráfrasis larga que no
  // calza entera es normal y no significa que falte el producto (el
  // aviso hacía decir «no tenemos detector de humo» presentando el
  // detector de humo exacto). Y un concepto está CUBIERTO por
  // sinónimo si una de sus palabras distintivas (peso IDF alto) ya
  // apareció en un concepto que sí calzó: «sensor de humo» ausente
  // con «detector de humo» presente es el mismo producto; «huella»
  // sin aparecer en ningún concepto calzado sí es un requisito
  // incumplido y se avisa.
  const matchedTokens = new Set(
    [...matchedConcepts].flatMap((c) => c.split(/\s+/)),
  );
  // Vocabulario de los atributos que la capa determinista YA
  // detectó y filtró: si el cliente dijo «bala» y el formato bala
  // está aplicado como filtro, el concepto «camara bala» no está
  // «ausente» aunque el registro diga «bullet» en inglés (el aviso
  // hacía negar la cámara bala con micrófono presentándola).
  const attrVocab = new Set<string>();
  if (effectiveAttrs.format === "bullet") {
    attrVocab.add("bullet");
    attrVocab.add("bala");
  }
  if (effectiveAttrs.format === "dome") {
    attrVocab.add("dome");
    attrVocab.add("domo");
  }
  if (effectiveAttrs.format === "turret") {
    attrVocab.add("turret");
    attrVocab.add("torreta");
  }
  if (effectiveAttrs.format === "ptz") attrVocab.add("ptz");
  if (effectiveAttrs.technology === "analog") {
    attrVocab.add("analog");
    attrVocab.add("analoga");
    attrVocab.add("turbo");
    attrVocab.add("coaxial");
  }
  const absentConcepts = concepts.filter((c) => {
    if (matchedConcepts.has(c) || conceptWeak.has(c)) return false;
    const tokens = c.split(/\s+/);
    if (tokens.length > 3) return false;
    const covered = tokens.some(
      (t) => (tokenIdf.get(t) ?? 0) >= 1.5 && matchedTokens.has(t),
    );
    const coveredByAttr = tokens.some((t) => attrVocab.has(t));
    return !covered && !coveredByAttr;
  });
  const headerLines = [
    `INTERPRETACIÓN DE LA CONSULTA: el cliente pide ${intent.productType ?? intent.concepts.join(", ")}. Los productos de abajo son los que el catálogo real tiene para eso: preséntalos como la respuesta a su pedido, con sus precios.`,
    ...(countRule.note ? [countRule.note] : []),
    ...kitConfigNotes,
    ...(scenarioActive
      ? [
          locale === "en"
            ? "CUSTOMER SCENARIO: a large area and/or nighttime use (parking lot, warehouse, yard...). The options above were ordered for that scenario: IP cameras with higher documented resolution and infrared range first, because a large area at night needs coverage and detail, not the cheapest camera. Recommend along those lines and say why; do not present the lowest-priced option as the recommendation for that use."
            : "ESCENARIO DEL CLIENTE: un área grande y/o uso de noche (parqueo, bodega, patio…). Las opciones de arriba se ordenaron para ese escenario: cámaras IP de mayor resolución y alcance infrarrojo documentados primero, porque un área grande de noche necesita cobertura y detalle, no la cámara más barata. Recomienda en esa línea y di por qué; no presentes la opción más económica como la recomendada para ese uso.",
        ]
      : []),
    ...(effectiveAttrs.interpretedFamily
      ? [
          locale === "en"
            ? "NOTE: the customer named the product colloquially (for example “server” meaning the recorder). These products ARE what they asked for, under their technical catalog name: do not present them as “close alternatives” and do not say you don't have what they asked for."
            : "OJO: el cliente nombró el producto en lenguaje coloquial (por ejemplo «servidor» por el grabador). Estos productos SON el producto que pidió, con su nombre técnico de catálogo: no los presentes como «alternativas cercanas» ni digas que no tienes lo que pidió.",
        ]
      : []),
    ...(absentConcepts.length > 0
      ? [
          `OJO: de lo pedido, esto NO consta en el registro de ninguno de los productos de abajo: ${absentConcepts.slice(0, 3).join(", ")}. Dilo con honestidad (no afirmes que los productos lo tienen) y ofrécelos solo como las alternativas más cercanas.`,
        ]
      : []),
    ...(effectiveAttrs.excludedBrandLabels.length > 0
      ? [
          `MARCA EXCLUIDA POR EL CLIENTE: ${effectiveAttrs.excludedBrandLabels.join(" / ")}. No presentes ni menciones productos de esa marca como opción.`,
        ]
      : []),
  ];

  // Fichas en paralelo, en el orden de las tarjetas (latencia 2026-12-15).
  const detailTexts = (
    await Promise.all(
      cards
        .slice(0, MAX_CONTEXT_PRODUCTS)
        .map((card) => productDetailText(card, locale)),
    )
  ).filter((text) => text.length > 0);

  const listing = top
    .map((s) => {
      const notes: string[] = [];
      if (s.base.matched.length > 0)
        notes.push(`Cumple: ${s.base.matched.join(", ")}`);
      if (s.base.missing.length > 0)
        notes.push(`No consta: ${s.base.missing.join(", ")}`);
      return `- ${s.base.card.name} (SKU ${s.base.card.sku}, ${s.base.card.brand}) — precio $${s.base.card.price.toFixed(2)}${kitConfigLabel(s.base.card, locale)} — ${s.base.card.url}${notes.length ? ` [${notes.join(" · ")}]` : ""}`;
    })
    .join("\n");

  const contextText = [
    ...headerLines,
    "PRODUCTOS DEL CATÁLOGO QUE CORRESPONDEN A LO PEDIDO (datos reales, precios):",
    listing,
    ...(detailTexts.length
      ? ["", "FICHAS DE LOS PRIMEROS RESULTADOS:", ...detailTexts]
      : []),
  ].join("\n");

  const topNameHits = Math.max(0, ...top.map((s) => s.nameHits));
  return {
    cards,
    contextText,
    kitConfigCard: cards.find((c) => c.config),
    interpretedFamily: effectiveAttrs.interpretedFamily,
    // La vía de conceptos también puntúa con scoreRow, que filtra
    // por familia/dispositivo: con familia fuerte o dispositivo
    // fijados, sus tarjetas también son de la familia pedida por
    // construcción (la barrera y el videoportero ganaban por esta
    // vía y el portón de familia no los cubría). Y cuando el nombre
    // del mejor candidato cubre por sí solo dos o más conceptos del
    // pedido («switch» + «poe» + «8 puertos» en el nombre del
    // switch), el producto ES lo nombrado aunque la familia no
    // tenga clase determinista (red no la tiene): la negación de
    // apertura sobre él también es falsa.
    familyVerified:
      effectiveAttrs.alarmDevice !== null ||
      effectiveAttrs.kind === "alarm" ||
      effectiveAttrs.kind === "gate" ||
      effectiveAttrs.kind === "intercom" ||
      effectiveAttrs.kind === "kit" ||
      effectiveAttrs.kind === "nvr" ||
      effectiveAttrs.kind === "dvr" ||
      effectiveAttrs.kind === "recorder" ||
      topNameHits >= 2,
    topNameHits,
  };
}

/** ¿La intención detectada es SOLO una marca, sin familia ni atributos? */
function isBrandOnly(attrs: DetectedAttributes): boolean {
  return (
    attrs.brandIds.length > 0 &&
    attrs.excludedBrandIds.length === 0 &&
    attrs.resolutionMp === null &&
    !attrs.colorNight &&
    !attrs.audio &&
    !attrs.autoTracking &&
    !attrs.solar &&
    !attrs.powerBackup &&
    !attrs.bulkCable &&
    !attrs.storageDevice &&
    !attrs.powerDevice &&
    !attrs.networkDevice &&
    !attrs.biometric &&
    attrs.accessKind === null &&
    !attrs.photocell &&
    attrs.format === null &&
    attrs.kind === null &&
    attrs.alarmDevice === null &&
    attrs.channels === null &&
    attrs.ports === null &&
    !attrs.poe &&
    attrs.technology === null &&
    attrs.capacityKg === null &&
    attrs.gateType === null
  );
}

/**
 * Busca en el catálogo vivo lo relacionado con el mensaje y devuelve las
 * tarjetas (para el widget) y el texto de contexto (para el modelo).
 *
 * DISCIPLINA DE TARJETAS: las tarjetas adjuntas son EXACTAMENTE los
 * candidatos que pasaron los filtros duros de la intención interpretada
 * (marca pedida, marca excluida, familia, formato, tecnología). Si el
 * cliente pidió con restricciones y ningún candidato las pasa, van CERO
 * tarjetas: el respaldo por palabras clave NO rellena con productos que
 * solo coinciden por la marca o por una palabra suelta (ese relleno era
 * el que pegaba siempre el mismo puñado de soportes Hikvision tras
 * cualquier consulta que la vía de atributos no resolvía). El respaldo
 * por palabras clave queda solo para consultas sin intención detectable
 * (un modelo suelto, un nombre de producto) y para la mención de marca
 * sin más, donde además se valida la marca de cada tarjeta.
 */
/** Atributos vacíos para la vía de conceptos sin detección determinista. */
function emptyDetectedAttributes(): DetectedAttributes {
  return {
    brandIds: [],
    brandLabels: [],
    excludedBrandIds: [],
    excludedBrandLabels: [],
    currentKind: null,
    currentAlarmDevice: null,
    resolutionMp: null,
    colorNight: false,
    audio: false,
    autoTracking: false,
    solar: false,
    batteryPowered: false,
    powerBackup: false,
    bulkCable: false,
    storageDevice: false,
    powerDevice: false,
    networkDevice: false,
    biometric: false,
    accessKind: null,
    photocell: false,
    offlineCapable: false,
    demandingScenario: false,
    format: null,
    kind: null,
    alarmDevice: null,
    channels: null,
    kitDisk: null,
    cameraCountAmbiguous: false,
    ports: null,
    poe: false,
    technology: null,
    capacityKg: null,
    gateType: null,
  };
}

/**
 * Productos que un texto (la respuesta anterior del asistente) nombró,
 * resueltos contra el catálogo por sus modelos/SKU. Sirve a la
 * anáfora: el seguimiento habla de ESTOS productos, no de una
 * búsqueda nueva.
 */
async function productsNamedInText(
  text: string,
  locale: Locale,
): Promise<ChatCatalogContext | null> {
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.match(/[A-Za-z0-9][A-Za-z0-9\-/.]{2,}/g) ?? []) {
    const token = raw.replace(/[.\-/]+$/, "");
    if (token.length < 5) continue;
    if (!/\d/.test(token) || !/[A-Za-z]/.test(token)) continue;
    if (!/[-/]/.test(token) && token.length < 7) continue;
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tokens.push(token);
    if (tokens.length >= 8) break;
  }
  if (tokens.length === 0) return null;
  const admin = createSupabaseAdminClient();
  const cards: ChatProductCard[] = [];
  const usedIds = new Set<string>();
  for (const token of tokens) {
    if (cards.length >= MAX_CARDS) break;
    const { data } = await admin
      .from("products")
      .select(
        "id, sku, name, name_en, price_client, slug, brands(name, name_en), product_images(url, is_primary, sort_order)",
      )
      .eq("active", true)
      .or(`sku.eq.${token},name.ilike.%${token}%,name_en.ilike.%${token}%`)
      .limit(3);
    for (const row of (data ?? []) as unknown as PoolRow[]) {
      if (usedIds.has(row.id) || cards.length >= MAX_CARDS) continue;
      usedIds.add(row.id);
      const images = [...(row.product_images ?? [])].sort((a, b) => {
        if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
        return (a.sort_order ?? 0) - (b.sort_order ?? 0);
      });
      cards.push({
        id: row.id,
        name: storefrontLocalizedText(locale, row.name, row.name_en),
        sku: row.sku,
        brand: row.brands
          ? storefrontLocalizedText(locale, row.brands.name, row.brands.name_en)
          : "",
        price: row.price_client,
        url: `/products/${row.slug}`,
        imageUrl: images[0]?.url ?? null,
      });
    }
  }
  if (cards.length === 0) return null;
  return buildContextFromCards(cards, locale);
}

/** Ventanas de 2-3 palabras con contenido del propio mensaje. */
function messageWindowConcepts(message: string): string[] {
  const tokens = scoringText(message).split(/\s+/).filter(Boolean);
  const FRAME = new Set([
    "venden", "tienen", "hay", "busco", "quiero", "necesito",
    "consiguen", "vende", "tiene", "dan", "ofrecen",
  ]);
  while (tokens.length > 0 && FRAME.has(tokens[0])) tokens.shift();
  const GENERIC = new Set([
    "de", "la", "el", "en", "con", "para", "por", "un", "una",
    "del", "los", "las", "y", "o", "a", "al", "que", "se", "solo",
  ]);
  // Orden por contenido: las ventanas con más palabras de contenido
  // primero (con el orden natural, «panel solar» quedaba novena y
  // fuera del tope en su propia pregunta), y al final las palabras
  // sueltas con contenido («solar», «rollo»), que también nombran.
  const scored: Array<{ text: string; content: number }> = [];
  for (let n = 3; n >= 2; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const w = tokens.slice(i, i + n);
      const content = w.filter((t) => !GENERIC.has(t)).length;
      if (content > 0) scored.push({ text: w.join(" "), content });
    }
  }
  for (const t of tokens) {
    if (!GENERIC.has(t) && t.length >= 4) scored.push({ text: t, content: 1 });
  }
  scored.sort((a, b) => b.content - a.content);
  const seen = new Set<string>();
  const windows: string[] = [];
  for (const s of scored) {
    if (seen.has(s.text)) continue;
    seen.add(s.text);
    windows.push(s.text);
    if (windows.length >= 10) break;
  }
  return windows;
}

/* ------------------------------------------------------------------ */
/* Memoria conversacional (mandato de Jose, 2026-12-12)                */
/*                                                                     */
/* El chat trataba cada turno casi aislado: el widget mandaba 12      */
/* mensajes de texto, la recuperación veía 3 textos del cliente y el   */
/* intérprete otros 3, y NADIE sabía con exactitud qué productos se    */
/* le habían enseñado al cliente ni en qué orden (se adivinaba         */
/* parseando la prosa de la última respuesta). Ahora el widget manda   */
/* los SKU mostrados con cada turno del asistente y esta capa los      */
/* resuelve contra el catálogo vivo: la referencia («la segunda»,      */
/* «el primero que me mostraste») se resuelve DETERMINÍSTICAMENTE      */
/* contra esa lista, y el modelo que redacta recibe el estado de la    */
/* conversación (necesidad acumulada + productos mostrados) para       */
/* sostener secuencias largas sin perder el hilo.                      */
/* ------------------------------------------------------------------ */

/** Tarjetas de unos SKU concretos, en el orden dado, solo activos. */
async function cardsBySkus(
  skus: string[],
  locale: Locale,
): Promise<ChatProductCard[]> {
  const wanted = skus.slice(0, MAX_CARDS);
  if (wanted.length === 0) return [];
  const admin = createSupabaseAdminClient();
  // UNA sola consulta para todos los SKU (latencia 2026-12-15):
  // la versión anterior pagaba una consulta por SKU en serie, y
  // resolveShownTurns la llama por cada turno mostrado de la
  // conversación: un seguimiento tardío cargaba hasta 24
  // consultas secuenciales antes de buscar nada. El orden de
  // pantalla se reconstruye en memoria desde la lista pedida.
  const { data } = await admin
    .from("products")
    .select(
      "id, sku, name, name_en, price_client, slug, brands(name, name_en), product_images(url, is_primary, sort_order)",
    )
    .eq("active", true)
    .in("sku", wanted);
  const bySku = new Map<string, PoolRow>();
  for (const row of (data ?? []) as unknown as PoolRow[]) {
    if (!bySku.has(row.sku)) bySku.set(row.sku, row);
  }
  const cards: ChatProductCard[] = [];
  for (const sku of wanted) {
    const row = bySku.get(sku);
    if (!row) continue;
    const images = [...(row.product_images ?? [])].sort((a, b) => {
      if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
      return (a.sort_order ?? 0) - (b.sort_order ?? 0);
    });
    cards.push({
      id: row.id,
      name: storefrontLocalizedText(locale, row.name, row.name_en),
      sku: row.sku,
      brand: row.brands
        ? storefrontLocalizedText(locale, row.brands.name, row.brands.name_en)
        : "",
      price: row.price_client,
      url: `/products/${row.slug}`,
      imageUrl: images[0]?.url ?? null,
    });
  }
  return cards;
}

/**
 * Turnos de productos de la conversación: por cada turno del
 * asistente que enseñó tarjetas, la lista resuelta de tarjetas en
 * su orden de pantalla. Se conservan el PRIMER turno con
 * productos de la conversación y los 3 más recientes: sin el
 * primero, «lo primero que me mostraste» resolvía contra el
 * primer turno de la ventana reciente, que no es el primero de
 * la conversación (fallo en vivo del 2026-12-12: a los 7 turnos
 * respondió con una fotocelda en vez del motor inicial).
 */
async function resolveShownTurns(
  turns: ChatConversationTurn[],
  locale: Locale,
): Promise<ChatProductCard[][]> {
  const withSkus = turns.filter(
    (t) =>
      t.role === "assistant" && t.shownSkus && t.shownSkus.length > 0,
  );
  const kept = [
    ...withSkus.slice(0, 1),
    ...withSkus.slice(1).slice(-3),
  ].filter((t, i, arr) => arr.indexOf(t) === i);
  const resolved: ChatProductCard[][] = [];
  for (const turn of kept) {
    const cards = await cardsBySkus(turn.shownSkus ?? [], locale);
    if (cards.length > 0) resolved.push(cards);
  }
  return resolved;
}

const ORDINAL_PATTERNS: Array<{ re: RegExp; index: number | "last" }> = [
  { re: /\bsegund[oa]\b|\bsecond\b/, index: 2 },
  { re: /\btercer[oa]?\b|\bthird\b/, index: 3 },
  { re: /\bcuart[oa]\b|\bfourth\b/, index: 4 },
  { re: /\bquint[oa]\b|\bfifth\b/, index: 5 },
  { re: /\bultim[oa]\b|\blast\b/, index: "last" },
  { re: /\bprimer[oa]?\b|\bfirst\b/, index: 1 },
];

/**
 * Resuelve una referencia ordinal a los productos MOSTRADOS («la
 * segunda», «el primero», «la opción 2», «la última») contra el
 * turno de productos más reciente, que es la lista que el cliente
 * tiene en pantalla. «Lo primero que me mostraste» apunta al primer
 * producto del PRIMER turno con productos de la conversación.
 */
function resolveShownReference(
  message: string,
  shownTurns: ChatProductCard[][],
): ChatProductCard | null {
  if (shownTurns.length === 0) return null;
  const t = scoringText(message);
  if (
    /primero que me (mostraste|ensenaste)|lo primero que me|first (one |thing )?(you|u) showed/.test(
      t,
    )
  ) {
    return shownTurns[0][0] ?? null;
  }
  const lastTurn = shownTurns[shownTurns.length - 1];
  const numeric =
    t.match(/\b(?:opcion|option|numero|number)\s*(\d{1,2})\b/) ??
    (t.length <= 60 ? t.match(/\b(?:la|el)\s+(\d{1,2})\b/) : null);
  if (numeric) {
    const n = parseInt(numeric[1], 10);
    if (n >= 1 && n <= lastTurn.length) return lastTurn[n - 1];
    return null;
  }
  for (const { re, index } of ORDINAL_PATTERNS) {
    if (!re.test(t)) continue;
    if (index === "last") return lastTurn[lastTurn.length - 1] ?? null;
    return lastTurn[index - 1] ?? null;
  }
  return null;
}

const COLOR_WORD_RE = /\b(black|white|negro|blanco)\b/g;

function colorOfName(name: string): "black" | "white" | null {
  const t = scoringText(name);
  if (/\bblack\b|\bnegro\b/.test(t)) return "black";
  if (/\bwhite\b|\bblanco\b/.test(t)) return "white";
  return null;
}

/**
 * Gemelo de color de una tarjeta: el mismo producto en el otro
 * color (los pares del catálogo difieren solo por la palabra de
 * color en el nombre). Se busca por el token de modelo del nombre
 * y se exige que el nombre sin la palabra de color sea idéntico.
 */
async function findColorTwin(
  card: ChatProductCard,
  wantBlack: boolean,
  locale: Locale,
): Promise<ChatProductCard | null> {
  const base = scoringText(card.name)
    .replace(COLOR_WORD_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return null;
  const modelToken = (card.name.match(/[A-Za-z0-9][A-Za-z0-9\-/.]{4,}/g) ?? [])
    .filter((tok) => /\d/.test(tok) && /[A-Za-z]/.test(tok))
    .sort((a, b) => b.length - a.length)[0];
  if (!modelToken) return null;
  const safeToken = modelToken.replace(/[%_]/g, "");
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("products")
    .select(
      "id, sku, name, name_en, price_client, slug, brands(name, name_en), product_images(url, is_primary, sort_order)",
    )
    .eq("active", true)
    .or(`name.ilike.%${safeToken}%,name_en.ilike.%${safeToken}%`)
    .limit(10);
  for (const row of (data ?? []) as unknown as PoolRow[]) {
    if (row.id === card.id) continue;
    const names = [row.name, row.name_en ?? ""];
    for (const rawName of names) {
      if (!rawName) continue;
      const color = colorOfName(rawName);
      if (color !== (wantBlack ? "black" : "white")) continue;
      const candidateBase = scoringText(rawName)
        .replace(COLOR_WORD_RE, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (candidateBase !== base) continue;
      const images = [...(row.product_images ?? [])].sort((a, b) => {
        if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
        return (a.sort_order ?? 0) - (b.sort_order ?? 0);
      });
      return {
        id: row.id,
        name: storefrontLocalizedText(locale, row.name, row.name_en),
        sku: row.sku,
        brand: row.brands
          ? storefrontLocalizedText(locale, row.brands.name, row.brands.name_en)
          : "",
        price: row.price_client,
        url: `/products/${row.slug}`,
        imageUrl: images[0]?.url ?? null,
      };
    }
  }
  return null;
}

/** Resumen corto de la necesidad acumulada según los atributos finales. */
function summarizeNeed(
  attrs: DetectedAttributes | null,
  locale: Locale,
): string | null {
  if (!attrs) return null;
  const en = locale === "en";
  const parts: string[] = [];
  const kindLabels: Record<string, [string, string]> = {
    camera: ["cámaras", "cameras"],
    kit: ["kit de cámaras", "camera kit"],
    nvr: ["grabador NVR", "NVR recorder"],
    dvr: ["grabador DVR/XVR", "DVR/XVR recorder"],
    recorder: ["grabador", "recorder"],
    gate: ["motor/operador de portón", "gate operator"],
    intercom: ["videoportero", "video intercom"],
    alarm: ["alarma", "alarm system"],
  };
  if (attrs.kind && kindLabels[attrs.kind]) {
    parts.push(kindLabels[attrs.kind][en ? 1 : 0]);
  } else if (attrs.storageDevice) {
    parts.push(en ? "hard drive" : "disco duro");
  } else if (attrs.powerDevice) {
    parts.push(en ? "power supply" : "fuente de poder");
  } else if (attrs.networkDevice) {
    parts.push(en ? "network equipment" : "equipo de red");
  } else if (attrs.powerBackup) {
    parts.push(en ? "battery backup (UPS)" : "respaldo de energía (UPS)");
  }
  if (attrs.brandLabels.length > 0) parts.push(attrs.brandLabels.join(" / "));
  if (attrs.technology === "ip") parts.push("IP");
  if (attrs.technology === "analog")
    parts.push(en ? "analog" : "análogas");
  if (attrs.resolutionMp !== null) parts.push(`${attrs.resolutionMp} MP`);
  if (attrs.format) parts.push(attrs.format);
  if (attrs.channels !== null)
    parts.push(
      en ? `${attrs.channels} channels/cameras` : `${attrs.channels} canales/cámaras`,
    );
  if (attrs.capacityKg !== null) parts.push(`${attrs.capacityKg} kg`);
  if (attrs.colorNight) parts.push(en ? "color night vision" : "visión nocturna a color");
  if (attrs.audio) parts.push(en ? "with audio" : "con audio");
  if (attrs.poe) parts.push("PoE");
  if (attrs.solar) parts.push("solar");
  if (attrs.offlineCapable)
    parts.push(en ? "works without internet (cellular)" : "funciona sin internet (celular)");
  if (attrs.bulkCable) parts.push(en ? "bulk cable" : "cable por rollo");
  if (attrs.excludedBrandLabels.length > 0) {
    parts.push(
      (en ? "excluding " : "sin ") + attrs.excludedBrandLabels.join(" / "),
    );
  }
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * Estado de la conversación para el prompt del modelo que redacta:
 * la necesidad acumulada y los productos ya mostrados, numerados.
 * Solo datos públicos resueltos contra el catálogo vivo.
 */
function buildConversationStateText(
  shownTurns: ChatProductCard[][],
  needSummary: string | null,
  locale: Locale,
): string | null {
  const en = locale === "en";
  const lines: string[] = [];
  if (needSummary) {
    lines.push(
      en
        ? `What the customer has been looking for in this conversation: ${needSummary}.`
        : `Lo que el cliente viene buscando en esta conversación: ${needSummary}.`,
    );
  }
  if (shownTurns.length > 0) {
    const last = shownTurns[shownTurns.length - 1];
    lines.push(
      en
        ? "Products you already showed the customer, most recent turn (numbered, in the order shown):"
        : "Productos que ya le mostraste al cliente, turno más reciente (numerados, en el orden mostrado):",
    );
    last.forEach((c, i) => {
      lines.push(
        `${i + 1}. ${c.name} (SKU ${c.sku}, ${c.brand}) — ${en ? "price" : "precio"} $${c.price.toFixed(2)}`,
      );
    });
    const earlier = shownTurns.slice(0, -1).flat();
    if (earlier.length > 0) {
      lines.push(
        (en ? "Shown earlier in the conversation: " : "Mostrados antes en la conversación: ") +
          earlier.map((c) => `${c.name} (SKU ${c.sku})`).join("; ") +
          ".",
      );
    }
    lines.push(
      en
        ? "When the customer says \"the second one\", \"the first one\", \"that one\" or similar, they mean this numbered list from the most recent turn."
        : "Cuando el cliente diga «la segunda», «el primero», «ese» o similar, se refiere a esta lista numerada del turno más reciente.",
    );
  }
  return lines.length > 0 ? lines.join("\n") : null;
}

/**
 * Contexto compacto para el INTÉRPRETE: los turnos recientes con
 * sus dos voces y los productos mostrados numerados, para que
 * resuelva referencias y acumule requisitos entre turnos.
 */
function buildConversationDigest(
  turns: ChatConversationTurn[],
  shownTurns: ChatProductCard[][],
  locale: Locale,
): string | undefined {
  const en = locale === "en";
  const lines: string[] = [];
  const recent = turns.slice(-8);
  if (recent.length > 0) {
    lines.push(
      en
        ? "Recent turns of this conversation:"
        : "Turnos recientes de esta conversación:",
    );
    for (const t of recent) {
      const who =
        t.role === "user"
          ? en
            ? "Customer"
            : "Cliente"
          : en
            ? "Assistant"
            : "Asistente";
      lines.push(`- ${who}: ${t.content.slice(0, 200)}`);
    }
  }
  if (shownTurns.length > 0) {
    const last = shownTurns[shownTurns.length - 1];
    lines.push(
      en
        ? "Products shown to the customer in the most recent product turn (numbered, in order):"
        : "Productos mostrados al cliente en el turno de productos más reciente (numerados, en orden):",
    );
    last.forEach((c, i) => {
      lines.push(`${i + 1}. ${c.name} (SKU ${c.sku}, ${c.brand})`);
    });
    const earlier = shownTurns.slice(0, -1).flat();
    if (earlier.length > 0) {
      lines.push(
        (en ? "Shown earlier: " : "Mostrados antes: ") +
          earlier.map((c) => `${c.name} (SKU ${c.sku})`).join("; "),
      );
    }
  }
  const text = lines.join("\n").slice(0, 2600);
  return text.length > 0 ? text : undefined;
}

/**
 * Resuelve el mensaje contra la lista de productos MOSTRADOS si
 * trae una referencia ordinal («la segunda», «el primero que me
 * mostraste», «la opción 2»): devuelve el contexto de ESA tarjeta
 * (o de su gemelo de color si pide otro color y existe). Si el
 * mensaje no referencia lo mostrado, devuelve null y el flujo
 * sigue por los caminos de siempre.
 */
async function tryShownReference(
  message: string,
  shownTurns: ChatProductCard[][],
  locale: Locale,
): Promise<ChatCatalogContext | null> {
  const refCard = resolveShownReference(message, shownTurns);
  if (!refCard) return null;
  const headerLine =
    locale === "en"
      ? "PRODUCT THE CUSTOMER IS REFERRING TO, PER THIS CONVERSATION (already shown before; answer about THIS product):"
      : "PRODUCTO AL QUE EL CLIENTE SE REFIERE SEGÚN ESTA CONVERSACIÓN (ya se le mostró antes; responde sobre ESTE producto):";
  const refColorWord = scoringText(message).match(
    /\b(negro|black|blanco|white)\b/,
  );
  if (!refColorWord) {
    const ctx = await buildContextFromCards([refCard], locale, [headerLine]);
    return { ...ctx, referredCard: refCard };
  }
  const wantBlack = /negro|black/.test(refColorWord[1]);
  if (colorOfName(refCard.name) === (wantBlack ? "black" : "white")) {
    const ctx = await buildContextFromCards([refCard], locale, [headerLine]);
    return { ...ctx, referredCard: refCard };
  }
  const twin = await findColorTwin(refCard, wantBlack, locale);
  if (twin) {
    const ctx = await buildContextFromCards([twin], locale, [headerLine]);
    return { ...ctx, referredCard: twin };
  }
  return null;
}

function normalizeModelToken(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

async function findExactModelCard(
  message: string,
  locale: Locale,
): Promise<ChatProductCard | null> {
  const tokens = message.match(/[A-Za-z0-9][A-Za-z0-9\-/]{4,}[A-Za-z0-9]/g) ?? [];
  const seen = new Set<string>();
  const admin = createSupabaseAdminClient();
  for (const raw of tokens) {
    const token = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
    const normalized = normalizeModelToken(token);
    if (
      token.length < 6 ||
      normalized.length < 6 ||
      !/[A-Za-z]/.test(token) ||
      !/\d/.test(token) ||
      seen.has(normalized)
    ) {
      continue;
    }
    seen.add(normalized);
    const { data } = await admin
      .from("products")
      .select("sku, name, name_en")
      .eq("active", true)
      .ilike("sku", `%${token}%`)
      .limit(10);
    const rows = (data ?? []) as Array<{
      sku: string;
      name: string;
      name_en: string | null;
    }>;
    let row = rows.find((r) => normalizeModelToken(r.sku) === normalized);
    if (!row) {
      const { data: nameData } = await admin
        .from("products")
        .select("sku, name, name_en")
        .eq("active", true)
        .or(`name.ilike.%${token}%,name_en.ilike.%${token}%`)
        .limit(10);
      const nameRows = (nameData ?? []) as Array<{
        sku: string;
        name: string;
        name_en: string | null;
      }>;
      row = nameRows.find(
        (r) =>
          normalizeModelToken(r.name).includes(normalized) ||
          normalizeModelToken(r.name_en ?? "").includes(normalized),
      );
    }
    if (row) {
      const cards = await cardsBySkus([row.sku], locale);
      if (cards[0]) return cards[0];
    }
  }
  return null;
}

async function findKitsContainingModel(
  modelSku: string,
  locale: Locale,
): Promise<ChatProductCard[]> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("products")
    .select("sku, name, name_en")
    .eq("active", true)
    .or(
      `name.ilike.%${modelSku}%,name_en.ilike.%${modelSku}%,specifications.ilike.%${modelSku}%,specifications_en.ilike.%${modelSku}%`,
    )
    .limit(20);
  const rows = (data ?? []) as Array<{
    sku: string;
    name: string;
    name_en: string | null;
  }>;
  const kitSkus = rows
    .filter((r) => /\bkit\b/.test(scoringText(`${r.name} ${r.name_en ?? ""}`)))
    .map((r) => r.sku);
  return cardsBySkus(kitSkus, locale);
}

async function findConfigurableWithDisk(
  sizeTb: number,
  locale: Locale,
): Promise<ChatProductCard[]> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("product_variants")
    .select("product_id, sku")
    .eq("active", true)
    .ilike("sku", `%-${sizeTb}TB%`)
    .limit(100);
  const variantRows = (data ?? []) as Array<{
    product_id: string;
    sku: string;
  }>;
  const productIds = [...new Set(variantRows.map((r) => r.product_id))].slice(
    0,
    20,
  );
  if (productIds.length === 0) return [];
  const { data: productData } = await admin
    .from("products")
    .select("sku, name, name_en")
    .eq("active", true)
    .in("id", productIds)
    .limit(20);
  const rows = (productData ?? []) as Array<{
    sku: string;
    name: string;
    name_en: string | null;
  }>;
  const skus = rows
    .filter((r) =>
      /\bkit\b|grabador|recorder|\bnvr\b|\bdvr\b|\bxvr\b/.test(
        scoringText(`${r.name} ${r.name_en ?? ""}`),
      ),
    )
    .map((r) => r.sku);
  return cardsBySkus(skus, locale);
}

/**
 * KIT ARMADO POR COMPONENTES (pasada 2, 2026-12-15): el cliente
 * pide «un kit de alarma Ajax» y la marca NO vende ningún
 * producto-kit (verificado: 0 productos Ajax con «kit» en el
 * nombre; Ajax vende el sistema por componentes). Negarse sin
 * más («no veo un kit») es comercialmente falso: el sistema SÍ
 * se puede armar con componentes reales del catálogo. Esta
 * composición elige, SOLO de la marca pedida, el núcleo del
 * sistema (el Hub) y un representante real de cada dispositivo
 * básico (contacto de puerta, movimiento, teclado, sirena,
 * control remoto), cada uno con su precio real, y la
 * nota obliga a presentarlo como kit armado por componentes
 * con su total, nunca como un producto-kit que no existe.
 * Para kits de cámaras de una marca sin producto-kit: cámaras
 * reales de la marca + un grabador real de la marca.
 */
async function composeKitByComponents(
  attrs: DetectedAttributes,
  message: string,
  locale: Locale,
): Promise<ChatCatalogContext | null> {
  const st = scoringText(message);
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("products")
    .select("sku, name, name_en, price_client")
    .eq("active", true)
    .in("brand_id", attrs.brandIds);
  if (error || !data) return null;
  type CompRow = { sku: string; nameText: string; price: number };
  const rows: CompRow[] = (
    data as Array<{
      sku: string;
      name: string;
      name_en: string | null;
      price_client: number;
    }>
  ).map((r) => ({
    sku: r.sku,
    nameText: scoringText(`${r.name} ${r.name_en ?? ""}`),
    price: r.price_client,
  }));
  // Ningún hueco del kit puede caer en un ACCESORIO del
  // dispositivo (la placa frontal de la sirena no es la sirena):
  // la exclusión de piezas va por defecto en toda elección.
  const COMPONENT_EXCLUDE =
    /placa frontal|brandplate|soporte|holder|carcasa|tapa|bracket|montaje|frontal/;
  const pickCheapest = (
    re: RegExp,
    prefer?: (nameText: string) => number,
    exclude?: RegExp,
  ): string | null => {
    const cands = rows
      .filter((r) => re.test(r.nameText))
      .filter((r) => !COMPONENT_EXCLUDE.test(r.nameText))
      .filter((r) => !exclude || !exclude.test(r.nameText))
      .sort(
        (a, b) =>
          (prefer ? prefer(a.nameText) - prefer(b.nameText) : 0) ||
          a.price - b.price,
      );
    return cands.length > 0 ? cands[0].sku : null;
  };

  const brandLabel = attrs.brandLabels.join(" / ");
  let skus: string[] = [];
  let systemKind: "alarm" | "camera" | null = null;

  if (/\balarmas?\b|\balarm\b/.test(st)) {
    systemKind = "alarm";
    // El Hub base de la línea (el «Hub 2» a secas antes que las
    // variantes 4G/Plus, que son gama superior): la fuente de
    // poder «para Hub 2» NO es un hub aunque lo nombre.
    const hub = pickCheapest(
      ALARM_DEVICE_PRODUCT_RES.hub,
      (n) => (/\bhub 2\b/.test(n) && !/4g|plus/.test(n) ? 0 : 1),
      /fuente|power supply|holder|soporte|caja de conexiones/,
    );
    const door = pickCheapest(ALARM_DEVICE_PRODUCT_RES.door_contact);
    const motion = pickCheapest(ALARM_DEVICE_PRODUCT_RES.motion);
    const keypad = pickCheapest(ALARM_DEVICE_PRODUCT_RES.keypad);
    const siren = pickCheapest(ALARM_DEVICE_PRODUCT_RES.siren);
    const remote = pickCheapest(/space ?control|control remoto|remote control/);
    skus = [hub, door, motion, keypad, siren, remote].filter(
      (s): s is string => s !== null,
    );
    // Sin núcleo no hay sistema que armar: no se compone nada.
    if (!hub || skus.length < 3) return null;
  } else if (/\bcamaras?\b|\bcameras?\b/.test(st)) {
    systemKind = "camera";
    const recorder = pickCheapest(
      /\bnvr\b|\bdvr\b|\bxvr\b|network video recorder|digital video recorder/,
      undefined,
      /\bkit\b/,
    );
    const cameraSkus = rows
      .filter(
        (r) =>
          /camara|camera/.test(r.nameText) &&
          !INTERCOM_PRODUCT_RE.test(r.nameText) &&
          !/\bnvr\b|\bdvr\b|\bxvr\b|\bkit\b/.test(r.nameText) &&
          !isCameraAccessoryName(r.nameText),
      )
      .sort((a, b) => a.price - b.price)
      .slice(0, 4)
      .map((r) => r.sku);
    if (!recorder || cameraSkus.length === 0) return null;
    skus = [...cameraSkus, recorder];
  }
  if (systemKind === null || skus.length === 0) return null;

  const cards = await cardsBySkus(skus, locale);
  if (cards.length === 0) return null;
  const total = cards.reduce((sum, c) => sum + c.price, 0);
  const note =
    locale === "en"
      ? `KIT BUILT FROM COMPONENTS: the catalog has NO single "kit" product from ${brandLabel} for this: the brand sells the system BY COMPONENTS. The products below are REAL ${brandLabel} components picked to build the system the customer asked for${systemKind === "alarm" ? ", with the Hub/panel FIRST as the brain of the system" : ""}. Present them as a kit built from components: list each component with its price and give the TOTAL of the set, $${total.toFixed(2)}. Say clearly that it is a kit assembled from separate components (not one boxed product) and that quantities and devices can be adjusted. Do NOT just say you don't have the kit without offering this composition.`
      : `KIT ARMADO POR COMPONENTES: en el catálogo NO existe un producto «kit» de ${brandLabel} para esto: la marca vende el sistema POR COMPONENTES. Los productos de abajo son componentes REALES de ${brandLabel} elegidos para armar el sistema que el cliente pidió${systemKind === "alarm" ? ", con el Hub/panel PRIMERO como el cerebro del sistema" : ""}. Preséntalos como un kit armado por componentes: lista cada componente con su precio y da el TOTAL del conjunto, $${total.toFixed(2)}. Di con claridad que es un kit armado con componentes por separado (no un solo producto en caja) y que se pueden ajustar las cantidades y los dispositivos. NO digas solo que no tienes el kit sin ofrecer esta composición.`;
  const ctx = await buildContextFromCards(cards, locale, [note]);
  return { ...ctx, productSearch: true };
}

async function buildChatCatalogContextInner(
  message: string,
  locale: Locale,
  historyTexts: string[],
  lastAssistantText: string | undefined,
  conversation:
    | { shownTurns: ChatProductCard[][]; digest?: string }
    | undefined,
  sink: { needSummary?: string | null },
): Promise<ChatCatalogContext> {
  // PUERTAS DETERMINISTAS TEMPRANAS (auditoría ronda 2): se
  // resuelven antes de la interpretación general porque son
  // preguntas cerradas con una respuesta correcta verificable.
  {
    const st = scoringText(message);
    const en = locale === "en";
    // ¿Hay un kit con ESA cámara? La respuesta debe buscar la
    // cámara de la conversación dentro de los kits y, si ningún
    // kit la contiene, decirlo con claridad en vez de enseñar
    // kits IP de otras cámaras como si fueran la respuesta.
    if (
      /\bkit\b/.test(st) &&
      /\b(esa|ese|esta|este|that|this)\b/.test(st) &&
      ((conversation?.shownTurns.length ?? 0) > 0 || !!lastAssistantText)
    ) {
      try {
        let camera: ChatProductCard | undefined;
        if (lastAssistantText) {
          const named = await productsNamedInText(lastAssistantText, locale);
          camera =
            named?.cards.find((c) =>
              /\bcamara\b|\bcamera\b/.test(scoringText(c.name)),
            ) ?? named?.cards[0];
        }
        if (!camera) {
          const shown = conversation?.shownTurns.flat() ?? [];
          camera =
            [...shown]
              .reverse()
              .find((c) => /\bcamara\b|\bcamera\b/.test(scoringText(c.name))) ??
            shown[shown.length - 1];
        }
        if (camera) {
          const kits = await findKitsContainingModel(camera.sku, locale);
          if (kits.length > 0) {
            const ctx = await buildContextFromCards(kits, locale, [
              en
                ? `KITS THAT DO INCLUDE THE CAMERA FROM THIS CONVERSATION (${camera.name}, SKU ${camera.sku}): answer with these kits and say clearly that they include that exact camera.`
                : `KITS QUE SÍ INCLUYEN LA CÁMARA DE ESTA CONVERSACIÓN (${camera.name}, SKU ${camera.sku}): responde con estos kits y di con claridad que incluyen esa cámara exacta.`,
            ]);
            return { ...ctx, productSearch: true };
          }
          const alternatives = (
            await searchCards(en ? "camera kit" : "kit de camaras", locale)
          ).filter((c) => /camara|camera/.test(scoringText(c.name)));
          const ctx = await buildContextFromCards(alternatives, locale, [
            en
              ? `IMPORTANT: there is NO kit in the catalog with the exact camera from this conversation (${camera.name}, SKU ${camera.sku}). Say that clearly FIRST. The kits below use OTHER cameras: you may offer them only as different alternatives, never as kits with that camera.`
              : `IMPORTANTE: en el catálogo NO hay ningún kit con la cámara exacta de esta conversación (${camera.name}, SKU ${camera.sku}). Dilo claramente PRIMERO. Los kits de abajo usan OTRAS cámaras: puedes ofrecerlos solo como alternativas distintas, nunca como kits con esa cámara.`,
          ]);
          return { ...ctx, productSearch: true };
        }
      } catch (error) {
        console.error("[chat] fallo la puerta de kit con esa cámara:", error);
      }
    }
    // Comparación entre formatos: la respuesta correcta empieza
    // con la comparación en texto, no con tarjetas de un solo tipo.
    const formatDefs = [
      {
        key: "dome",
        re: /\bdomo\b|\bdome\b/,
        query: en ? "dome camera" : "camara domo",
      },
      {
        key: "bullet",
        re: /\bbullet\b|\bbala\b/,
        query: en ? "bullet camera" : "camara bullet",
      },
      {
        key: "turret",
        re: /\bturret\b|\btorreta\b/,
        query: en ? "turret camera" : "camara turret",
      },
      { key: "ptz", re: /\bptz\b/, query: en ? "ptz camera" : "camara ptz" },
    ];
    const comparedFormats = formatDefs.filter((f) => f.re.test(st));
    const comparisonSignal =
      /\bmejor\b|\bbetter\b|\bdiferencia\b|\bdifference\b|\bconviene\b|\bversus\b|\bvs\b|\bcompar\w*\b|\bwhich\b|\bcual\b/.test(
        st,
      );
    if (comparedFormats.length >= 2 && comparisonSignal) {
      try {
        const lists = await Promise.all(
          comparedFormats.map((f) => searchCards(f.query, locale)),
        );
        const cards: ChatProductCard[] = [];
        const used = new Set<string>();
        for (let i = 0; cards.length < MAX_CARDS; i++) {
          let added = false;
          for (const list of lists) {
            const card = list[i];
            if (card && !used.has(card.id)) {
              used.add(card.id);
              cards.push(card);
              added = true;
              if (cards.length >= MAX_CARDS) break;
            }
          }
          if (!added) break;
        }
        if (cards.length > 0) {
          const ctx = await buildContextFromCards(cards, locale, [
            en
              ? "COMPARISON QUESTION: first compare the requested camera types IN TEXT, briefly: dome cameras are discreet, vandal-resistant and typical for ceilings and indoors; bullet cameras are visible and deterrent, typical outdoors and often with longer infrared range; turret cameras are a middle ground, discreet and widely used outdoors; PTZ cameras move and zoom for wide areas. Then mention the options on the cards. Do not present only one type as if it were the comparison."
              : "PREGUNTA DE COMPARACIÓN: compara primero los tipos de cámara pedidos EN TEXTO, en breve: la domo es discreta, antivandálica y típica de techos e interiores; la bullet es visible y disuasoria, típica de exteriores y a menudo con infrarrojo de mayor alcance; la turret es intermedia, discreta y muy usada en exteriores; la PTZ se mueve y hace zoom para áreas amplias. Después menciona las opciones de las tarjetas. No presentes un solo tipo como si fuera la comparación.",
          ]);
          return { ...ctx, productSearch: true };
        }
      } catch (error) {
        console.error("[chat] fallo la puerta de comparación:", error);
      }
    }
    // ¿El kit trae disco? Los kits son configurables: el disco
    // se elige en la ficha y el precio depende de esa elección.
    if (
      /\bkit\b/.test(st) &&
      (/(trae|incluye|viene con|incluido)\b[^.?!]{0,30}\b(disco|hard drive)\b/.test(
        st,
      ) ||
        /\bdisco\b[^.?!]{0,20}\b(incluido|incluye)\b/.test(st) ||
        /\binclude[sd]?\b[^.?!]{0,20}\bhard drive\b/.test(st))
    ) {
      try {
        const count = st.match(/\b(\d{1,2})\s*(camaras|cameras)\b/);
        // Solo kits DE CÁMARAS: la búsqueda genérica de «kit»
        // traía kits de intercomunicación y control de acceso,
        // ruido junto a una respuesta que es de política del kit
        // de cámaras (verificado en producción, 2026-12-13).
        const cards = (
          await searchCards(
            count
              ? `kit ${count[1]} camaras`
              : en
                ? "camera kit"
                : "kit de camaras",
            locale,
          )
        ).filter((c) => /camara|camera/.test(scoringText(c.name)));
        const ctx = await buildContextFromCards(cards, locale, [
          en
            ? "ANSWER FIRST: our camera kits are configurable. The hard drive is NOT automatically included: on the kit page the customer chooses the configuration, including a no-hard-drive option and several drive sizes, and the kit price depends on that choice. Say that before mentioning any kit."
            : "RESPONDE PRIMERO: nuestros kits de cámaras son configurables. El disco duro NO viene incluido automáticamente: en la ficha del kit el cliente elige la configuración, incluida la opción sin disco duro y varios tamaños de disco, y el precio del kit depende de esa elección. Di eso antes de mencionar cualquier kit.",
        ]);
        return { ...ctx, productSearch: true };
      } catch (error) {
        console.error("[chat] fallo la puerta de disco en kit:", error);
      }
    }
    // Modelo exacto: si el cliente escribe un modelo que existe,
    // la respuesta es ESE producto con su precio, no parecidos.
    const asksKitWithModel =
      /\bkit\b/.test(st) && /\bcon\b|\bwith\b/.test(st);
    if (!asksKitWithModel) {
      try {
        const exact = await findExactModelCard(message, locale);
        if (exact) {
          const related = (await searchCards(message, locale))
            .filter((c) => c.id !== exact.id)
            .slice(0, 3);
          const ctx = await buildContextFromCards([exact, ...related], locale, [
            en
              ? `EXACT MODEL FOUND: the customer asked for the model ${exact.sku}, which IS in the catalog: ${exact.name}, price $${exact.price.toFixed(2)}. Answer with THIS product and THIS price first. The other products below are only related alternatives, not the asked model.`
              : `MODELO EXACTO ENCONTRADO: el cliente preguntó por el modelo ${exact.sku}, que SÍ está en el catálogo: ${exact.name}, precio $${exact.price.toFixed(2)}. Responde con ESTE producto y ESTE precio primero. Los demás productos de abajo son solo alternativas relacionadas, no el modelo pedido.`,
          ]);
          return { ...ctx, exactCard: exact, productSearch: true };
        }
      } catch (error) {
        console.error("[chat] fallo la puerta de modelo exacto:", error);
      }
    }
  }
  // PUERTAS DE TEMA CERRADO SIN INTERPRETACIÓN (auditoría UX
  // ronda 2, latencia): las puertas de este bloque solo leen el
  // mensaje (regex deterministas; no usan atributos detectados ni
  // la interpretación semántica) y devuelven la respuesta de tema
  // cerrado: políticas, servicios y productos fuera del mundo de
  // la tienda. Corren ANTES de detectAttributes y de
  // interpretChatIntent a propósito: un turno de política pagaba
  // la interpretación entera (2-3 llamadas al modelo) más la
  // detección de atributos para terminar en la misma nota, y esa
  // era la latencia de 8-28 s de las respuestas de política. Con
  // la puerta primero, el turno paga UNA sola llamada al modelo:
  // la que redacta la respuesta con las políticas del prompt.
  // PRODUCTO FUERA DEL MUNDO DE LA TIENDA: el dron. La tienda no
  // vende drones; en «venden drones con camara?» el sujeto es el
  // dron y ninguna vía debe rescatar cámaras por la mención
  // subordinada (la vista por conceptos, sin familia, validaba
  // cámaras con el concepto suelto «camara» de una de las pasadas
  // del intérprete: en vivo, 2026-12-12). Cero honesto con
  // derivación, decida lo que decida la interpretación.
  if (/\bdron(es)?\b|\bdrones?\b/.test(scoringText(message))) {
    return { cards: [], contextText: "", productSearch: true };
  }
  // KEY LARGO: POLÍTICA DE MÍNIMO DE INSTALACIÓN (Jose): en Key
  // Largo solo se aceptan instalaciones de 8 cámaras en adelante.
  // «vivo en key largo, quiero instalar 4 camaras» recibía los
  // kits de 4 como si la política no existiera (auditoría
  // 2026-12-13): la política vive en el prompt, pero la búsqueda
  // de productos la enterraba bajo 6 tarjetas. Con la zona y un
  // conteo de cámaras MENOR de 8 nombrado en un pedido de
  // instalación, la respuesta es la política, sin tarjetas: no se
  // ofrece lo que la tienda no acepta instalar allí. Sin conteo
  // (o con 8+) el flujo normal manda.
  {
    const st = scoringText(message);
    if (/\bkey largo\b/.test(st) && /\binstal\w*|\binstall\w*/.test(st)) {
      const wordNumbers: Record<string, number> = {
        una: 1, un: 1, uno: 1, dos: 2, tres: 3, cuatro: 4,
        cinco: 5, seis: 6, siete: 7,
      };
      let camCount: number | null = null;
      const digitCount = st.match(
        /\b(\d{1,3})\s*(camaras|cameras|canales|channels)\b/,
      );
      if (digitCount) {
        camCount = parseInt(digitCount[1], 10);
      } else {
        const wordCountMatch = st.match(
          /\b(una|uno|un|dos|tres|cuatro|cinco|seis|siete)\s+(camaras|cameras)\b/,
        );
        if (wordCountMatch) camCount = wordNumbers[wordCountMatch[1]] ?? null;
      }
      if (camCount !== null && camCount < 8) {
        return {
          cards: [],
          contextText:
            locale === "en"
              ? "STORE POLICY NOTE: the customer is in Key Largo and asks to install FEWER than 8 cameras. In Key Largo the store ONLY accepts installations of 8 cameras or more (store policy). Politely explain that policy, do NOT offer kits or cameras for a smaller installation there, and offer the free on-site estimate or WhatsApp with an advisor to coordinate an installation of 8 or more."
              : "NOTA DE POLÍTICA DE LA TIENDA: el cliente está en Key Largo y pide instalar MENOS de 8 cámaras. En Key Largo la tienda SOLO acepta instalaciones de 8 cámaras en adelante (política de la tienda). Explícale esa política con amabilidad, NO le ofrezcas kits ni cámaras para una instalación menor allí, y ofrécele el estimado gratuito en sitio o pasar a WhatsApp con un asesor para coordinar una instalación de 8 o más.",
          productSearch: true,
        };
      }
    }
  }
  // DESCUENTO POR CANTIDAD / MAYOREO (auditoría UX 2026-12-14):
  // «me hacen descuento si compro 20 camaras» salía con un volcado
  // de kits sin responder la pregunta. La respuesta de la tienda
  // es administrativa: precios de compañía para cuentas de empresa
  // aprobadas, nunca una negociación en el chat. La señal exige la
  // palabra de descuento MÁS contexto de volumen (una cantidad o
  // término de mayoreo), para no secuestrar la compra normal de un
  // producto «con descuento». Sin tarjetas: la pregunta no pide un
  // producto, pide una condición comercial.
  {
    const st = scoringText(message);
    const discountSignal =
      /\bdescuentos?\b|\brebaja\w*\b|\bmejor precio\b|\bwholesale\b|\bbulk discount\b|\bvolume discount\b/.test(
        st,
      );
    // COTIZACIÓN FORMAL POR VOLUMEN sin la palabra «descuento»
    // (auditoría UX ronda 9, 2026-12-16): «necesito 50 camaras
    // para un hotel quien me hace una cotizacion formal» no
    // entraba en esta puerta (no trae «descuento») y salió con
    // un volcado de 6 productos sin responder cómo se cotiza
    // formalmente. Pedir cotización formal CON una cantidad es
    // la misma gestión comercial que el descuento por volumen.
    const formalQuoteSignal =
      /\bcotizacion formal\b|\bformal quote\b|\bformal quotation\b/.test(st);
    const volumeSignal =
      /\b\d+\b/.test(st) ||
      /\bmayoreo\b|\bal por mayor\b|\bpor cantidad\b|\bpor volumen\b|\bwholesale\b|\bbulk\b|\bvolume\b/.test(
        st,
      );
    if ((discountSignal && volumeSignal) || (formalQuoteSignal && volumeSignal)) {
      return {
        cards: [],
        contextText:
          locale === "en"
            ? "NOTE: the customer is asking about a VOLUME DISCOUNT or wholesale pricing. The store does not negotiate prices in chat: businesses and installers register a COMPANY ACCOUNT and, once approved, see their company prices when signed in and can download a formal PDF quote from the cart. Explain that kindly, invite them to register their company, and offer WhatsApp with an advisor if they want help registering or an installation quote. NEVER reveal or estimate company prices and never promise a discount percentage."
            : "NOTA: el cliente pregunta por DESCUENTO POR CANTIDAD o precio de mayoreo. La tienda no negocia precios en el chat: las empresas e instaladores se registran como CUENTA DE COMPAÑÍA y, una vez aprobada su cuenta, ven sus precios de compañía al iniciar sesión y pueden descargar su cotización formal en PDF desde el carrito. Explícale eso con amabilidad, invítale a registrar su empresa y ofrécele WhatsApp con un asesor si quiere ayuda con el registro o una cotización. NUNCA reveles ni estimes precios de compañía ni prometas un porcentaje de descuento.",
        productSearch: false,
      };
    }
  }
  // PREGUNTA DE POLÍTICA O SERVICIO, NO DE PRODUCTO (auditoría
  // 2026-12-13): «que garantia tiene la instalacion de camaras
  // cableadas» se enrutaba a búsqueda y salía con 6 tarjetas de
  // kits sin responder la garantía de 2 años; «cuanto cuesta el
  // monitoreo de alarma para una casa?» respondía bien el precio
  // pero pegaba tarjetas sin relación (soportes, contactos,
  // sirenas). La política está en el prompt del modelo: lo que
  // fallaba era la búsqueda pegada a la pregunta. Señal
  // determinista, con el patrón de las demás puertas: tema de
  // política presente y SIN señal de compra de producto en el
  // mismo mensaje → cero tarjetas y la nota de que se responde
  // solo con las políticas. Si el mensaje también pide un
  // producto para comprar, el flujo normal manda.
  {
    const st = scoringText(message);
    // ESTADO DE UN PEDIDO YA HECHO (auditoría UX ronda 5,
    // 2026-12-15): «donde esta mi pedido» no calzaba con ningún
    // tema y caía a la búsqueda, que respondía con 6 tarjetas de
    // productos CAME sin relación. Preguntar por un pedido hecho
    // es gestión, no compra: la salida real de la tienda es su
    // página de consulta de pedidos (número de orden + correo de
    // la compra). También cubre el tiempo de entrega preguntado
    // sobre un pedido («cuanto tarda en llegar mi pedido a
    // Texas» tardaba 32,9 s por el camino largo).
    const orderStatusTopic =
      /\b(donde (esta|va|quedo)|estado de|estatus de|cuando (llega|me llega|entregan)|rastre\w*|seguimiento de|numero de (rastreo|seguimiento|tracking))\b[^.?!]{0,30}\b(pedido|orden|paquete|compra|envio)\b/.test(st) ||
      /\b(pedido|orden|paquete)\b[^.?!]{0,30}\b(donde|estado|estatus|rastre\w*|cuando|llego|llega|entregad\w*|enviado|en camino)\b/.test(st) ||
      /\bwhere is my (order|package|shipment)\b|\border status\b|\btrack\w* (my |the )?(order|package|shipment)\b|\btracking number\b/.test(st) ||
      /\bcuanto (tarda|demora|tardan)\b[^.?!]{0,30}\b(llegar|entreg\w*|envio|despach\w*)\b|\btiempo de entrega\b|\bdelivery time\b/.test(st) ||
      // DESPACHO EN VERBO (auditoría UX ronda 10, 2026-12-16):
      // «cuanto tardan en despachar un pedido» tardó 26,1 s y
      // «cuando despachan mi pedido» 29,1 s por el camino largo,
      // porque la puerta solo reconocía el sustantivo «despacho»
      // y las formas de entrega/llegada: el verbo despachar no
      // calzaba con ninguna. Es la misma pregunta de política de
      // procesamiento/despacho, con su nota de estado de pedido.
      /\bcuando\b[^.?!]{0,20}\bdespach\w*\b[^.?!]{0,20}\b(pedido|orden)\b/.test(st) ||
      /\bdespach\w*\b[^.?!]{0,20}\bmi (pedido|orden)\b/.test(st);
    // Cancelar un pedido ya hecho es la misma gestión (ronda 5):
    // «quiero cancelar mi pedido» tardaba 20,2 s y «como cancelo
    // una orden» 37,8 s con un «no tengo información». La salida
    // documentada: la recogida en tienda pendiente se cancela
    // desde el perfil (ronda 4); el resto lo resuelve un asesor.
    const orderCancelTopic =
      /\b(cancel\w*|anul\w*)\b[^.?!]{0,30}\b(pedido|orden|compra)\b/.test(st) ||
      /\b(pedido|orden)\b[^.?!]{0,20}\bcancel\w*\b/.test(st) ||
      /\bcancel (my |the )?(order|purchase)\b/.test(st);
    // CAMBIAR/MODIFICAR un pedido ya hecho es la misma gestión
    // (auditoría UX ronda 6, 2026-12-15): «puedo cambiar mi
    // pedido despues de pagarlo» no calzaba con ningún tema,
    // tardó 47,1 s por el camino largo y salió con «No puedo
    // ayudarte con eso» y 3 tarjetas ajenas. Cambiar un pedido
    // pagado no es una compra nueva: lo gestiona un asesor antes
    // del despacho, igual que la cancelación.
    const orderChangeTopic =
      /\b(cambi\w*|modific\w*|correg\w*|actualiz\w*)\b[^.?!]{0,30}\b(pedido|orden|compra)\b/.test(st) ||
      /\b(pedido|orden)\b[^.?!]{0,30}\b(cambi\w*|modific\w*)\b/.test(st) ||
      /\bchange (my |the )?(order|purchase)\b/.test(st) ||
      /\bmodify (my |the )?(order|purchase)\b/.test(st) ||
      // AGREGAR a un pedido ya hecho (auditoría UX ronda 16,
      // 2026-12-16): «puedo agregar una camara mas a mi pedido
      // que ya hice ayer» no traía cambiar/modificar y cayó a la
      // búsqueda: 6 tarjetas de cámaras como si fuera una compra
      // nueva (9,8 s). Agregar un producto a un pedido existente
      // es la misma gestión de cambio de pedido: lo coordina un
      // asesor antes del despacho, no se vende en el chat.
      /\b(agreg\w*|anad\w*|inclu\w*)\b[^.?!]{0,40}\b(pedido|orden|compra)\b/.test(st) ||
      /\badd\b[^.?!]{0,35}\b(to )?(my |the )?(order|purchase)\b/.test(st);
    // TIENDA FÍSICA / VISITA (auditoría UX ronda 6): «tienen
    // tienda fisica donde puedo ir a ver las camaras» respondía
    // la dirección correcta pero con 6 tarjetas de producto
    // pegadas (6,4 s), porque «tienda fisica» no era tema de
    // política y «ver las camaras» disparaba la búsqueda. Ir a
    // VER equipos a la tienda es una visita, no una búsqueda:
    // se responde con dirección y horario, sin tarjetas. La
    // señal es específica («tienda fisica», «showroom», visita)
    // para no secuestrar compras normales de productos.
    const storeVisitTopic =
      /\btienda fisica\b|\bphysical store\b|\bshowroom\b|\bvisit (the|your) store\b|\bpuedo (ir|pasar|visitar)\b[^.?!]{0,30}\b(tienda|local)\b|\btienda en\b|\blocal en\b|\bstore in\b|\bshop in\b/.test(st);
    // MÉTODO DE PAGO concreto (auditoría UX ronda 5): «puedo
    // pagar con tarjeta de credito» respondía el texto correcto
    // pero pegaba 5 tarjetas de ACCESO por la palabra «tarjeta»,
    // y «aceptan zelle» tardaba 26,7 s en el camino largo. Cómo
    // se paga es política: la forma «aceptan X» solo entra si el
    // mensaje trae además verbo de pago, para no secuestrar la
    // pregunta por un lector que «acepta tarjetas» de proximidad.
    const paymentMethodTopic =
      /\btarjetas? de (credito|debito)\b|\bcredit cards?\b|\bdebit cards?\b|\bzelle\b|\bpagar\b[^.?!]{0,25}\bcon (tarjeta|zelle|efectivo)\b|\bpay (with|by)\b[^.?!]{0,20}\b(card|cash|zelle)\b|\bdo you accept\b|\bcan i pay\b|\bopciones de pago\b|\bpayment options\b/.test(st) ||
      // «aceptan efectivo» a secas (auditoría UX ronda 7,
      // 2026-12-15): tardaba 32,8 s por el camino largo porque
      // la forma «aceptan X» exigía además un verbo de pago, y
      // «efectivo»/«cash» no lo traen. Para efectivo/cash la
      // forma «aceptan X» basta sola; para tarjetas/PayPal/
      // transferencias se mantiene la exigencia del verbo de
      // pago, que es la que protege «este lector acepta
      // tarjetas de proximidad» (pregunta de producto).
      /\b(aceptan|acepta|reciben|recibe)\b[^.?!]{0,25}\b(efectivo|cash)\b/.test(st) ||
      // «puedo pagar con cheque» / «aceptan cheques para pagar»
      // (auditoría UX ronda 11, 2026-12-16): en español tardaban
      // 20-25 s por el camino largo (texto correcto: el cheque es
      // «otro método» del conocimiento documentado), mientras la
      // forma en inglés («can i pay by check») respondía en
      // 1,5 s. El cheque solo entra PAREADO con verbo de pago o
      // de aceptación, para no tocar usos ajenos de «check».
      /\b(pagar|pago|aceptan|acepta|reciben|recibe)\b[^.?!]{0,25}\bcheques?\b/.test(st) ||
      /\bcheques?\b[^.?!]{0,20}\b(para pagar|de pago)\b/.test(st) ||
      /\bpay by check\b|\b(pay|paying|accept)\b[^.?!]{0,20}\bchecks?\b/.test(st) ||
      /\b(pago|pagar)\b[^.?!]{0,20}\ben efectivo\b|\bcash payment\b/.test(st) ||
      // «aceptan apple pay» (auditoría UX ronda 15, 2026-12-16):
      // tardó 23,0 s por el camino largo con el texto correcto.
      // Apple Pay / Google Pay son nombres de método de pago sin
      // ningún uso de producto posible: entran solos. La nota de
      // pago ya documenta la respuesta (en línea tarjeta o Shop
      // Pay; otro método lo revisa un asesor).
      /\bapple pay\b|\bgoogle pay\b|\bsamsung pay\b/.test(st) ||
      // «aceptan paypal» a secas y «puedo pagar por
      // transferencia bancaria» (auditoría UX ronda 17,
      // 2026-12-16): tardaron 10,3 s y 27,3 s por el camino
      // largo con el texto correcto. PayPal es un nombre de
      // método de pago sin uso de producto posible: entra solo,
      // como Apple Pay. La transferencia entra pareada con
      // verbo de pago/aceptación o con «bancaria», sin usos de
      // producto conocidos. La respuesta documentada es la
      // misma: en línea tarjeta o Shop Pay; otro método lo
      // revisa un asesor.
      /\bpaypal\b/.test(st) ||
      /\b(pagar|pago|aceptan|acepta|reciben|recibe)\b[^.?!]{0,25}\btransferencia\w*\b/.test(st) ||
      /\btransferencia\w*\b[^.?!]{0,20}\b(bancaria|para pagar|de pago)\b/.test(st) ||
      /\b(bank|wire) transfer\b|\bpay by transfer\b/.test(st) ||
      (/\b(aceptan|acepta|reciben|recibe)\b[^.?!]{0,25}\b(tarjetas?|paypal|transferencias?)\b/.test(st) &&
        /\bpag\w*\b/.test(st));
    // HABLAR CON UN HUMANO (auditoría UX ronda 7): «quiero
    // hablar con un humano» no era tema de ninguna puerta y
    // cayó a la búsqueda: 30,1 s y 3 tarjetas de DVR sin
    // relación pegadas a la derivación a WhatsApp. En inglés
    // «i need to talk to a real person» tardó 33,1 s con 1
    // tarjeta ajena. Pedir una persona es gestión, no compra:
    // la salida real es el asesor humano por WhatsApp o al
    // 786-395-1076, sin productos.
    // QUE ME LLAMEN (auditoría UX ronda 11, 2026-12-16): «me
    // pueden llamar por telefono para asesorarme» tardó 28,5 s
    // con 6 tarjetas ajenas y «necesito que me llamen» 15,6 s
    // por el camino largo: pedir una llamada es gestión de
    // contacto, no compra. El asistente no hace llamadas
    // salientes; la vía real es que el cliente llame al
    // 786-395-1076 o escriba por WhatsApp, donde un asesor lo
    // atiende. Sin productos y sin prometer una llamada de
    // vuelta a una hora concreta.
    const callbackTopic =
      /\b(me (pueden|puedes|podrian) llamar|llamenme|quiero que me llamen|necesito que me llamen|que me llamen)\b/.test(st) ||
      /\bcall me back\b|\bplease call me\b|\bcallback\b/.test(st);
    const humanTopic =
      /\b(hablar|pasar|comunicar\w*|contactar|conectar|atender)\b[^.?!]{0,30}\b(humano|persona real|asesor\w*|agente|representante)\b/.test(st) ||
      /\bquiero (un|una) (humano|asesor|agente|persona)\b|\bnecesito (un|una) (humano|asesor|agente)\b/.test(st) ||
      /\bagente humano\b|\bpersona real\b|\bhuman agent\b|\breal person\b/.test(st) ||
      /\btalk to (a |an )?(human|real person|agent|representative|someone)\b|\bspeak (to|with) (a |an )?(human|agent|representative|someone)\b|\bi need a human\b/.test(st);
    // SOPORTE / EQUIPO QUE DEJÓ DE FUNCIONAR (auditoría UX
    // ronda 7): «mi camara dejo de funcionar que hago» salía
    // con 6 tarjetas de cámaras nuevas (16,2 s) en vez de la
    // vía de garantía, porque la puerta cubría «no funciona»
    // pero no «dejo de funcionar»; y «tienen soporte tecnico
    // para configurar mi camara» salía con 6 tarjetas (la
    // señal genérica de compra lo bloqueaba todo). El cliente
    // ya TIENE el equipo: la respuesta es la garantía
    // documentada y el asesor que coordina la ayuda, no una
    // venta de reemplazo que no pidió.
    const supportTopic =
      /\bsoporte tecnico\b|\btechnical support\b|\btech support\b/.test(st) ||
      /\bmi (camara|camaras|alarma|sistema|grabador|nvr|dvr|xvr|equipo|producto|kit)\b[^.?!]{0,40}\b(dejo de funcionar|dejaron de funcionar|no funciona|no sirve|no prende|no enciende|se dano|esta danad\w*|falla|fallo)\b/.test(st) ||
      /\b(dejo|dejaron|deja) de funcionar\b/.test(st) ||
      /\bmy (camera|alarm|system|recorder|nvr|dvr|device|product)\b[^.?!]{0,40}\b(stopped working|not working|doesn'?t work|broke|broken|failed)\b/.test(st) ||
      /\b(ayuda|help)\b[^.?!]{0,30}\b(configurar|configuracion|instalar|conectar|setup|set up|configure|configuring)\b[^.?!]{0,20}\b(mi|mis|my)\b/.test(st);
    // ACCESO A LA CUENTA (auditoría UX ronda 8, 2026-12-15):
    // «se me olvido mi contrasena como entro a mi cuenta» no era
    // tema de ninguna puerta: tardó 41,3 s por el camino largo,
    // pegó 2 tarjetas ajenas y respondió «No puedo ayudarte con
    // eso», cuando la respuesta real es simple y está en el
    // propio flujo de la tienda: el acceso NO usa contraseña,
    // es por código de 6 dígitos enviado al correo (página de
    // inicio de sesión, pasos email → código). La contraseña de
    // un EQUIPO («la contrasena de mi camara/dvr») NO es esto:
    // si el mensaje nombra el equipo sin nombrar la cuenta, la
    // puerta no entra.
    const devicePasswordContext =
      /\b(camara|camaras|dvr|nvr|xvr|grabador|equipo|dispositivo|camera|recorder|device)\b/.test(st) &&
      !/\b(cuenta|account|sesion|session)\b/.test(st);
    const accountAccessTopic =
      !devicePasswordContext &&
      (/\b(olvide|olvido|olvid\w*|recuper\w*|perdi)\b[^.?!]{0,30}\b(contrasena|password|cuenta|acceso)\b/.test(st) ||
        /\bno puedo (entrar|acceder|ingresar|iniciar sesion)\b|\bno me deja (entrar|iniciar sesion|acceder)\b|\bcomo (entro|ingreso|accedo) a mi cuenta\b/.test(st) ||
        // EL CÓDIGO DE ACCESO NO LLEGA (auditoría UX ronda 17,
        // 2026-12-16): «no me llega el codigo para entrar a mi
        // cuenta» tardó 32,6 s y pegó 6 tarjetas de producto,
        // porque la puerta solo cubría la contraseña olvidada y
        // el «no puedo entrar», no el código que no llega. Es la
        // misma gestión de acceso: la nota de esta puerta ya
        // dice que revise spam y pida un código nuevo. Las
        // formas exigen «codigo» + llegada/cuenta para no tocar
        // «codigo de descuento» ni códigos de producto.
        /\bno me (llega|llego) el codigo\b|\bno recibi (el |mi )?codigo\b|\bno me llego ningun codigo\b/.test(st) ||
        /\bel codigo\b[^.?!]{0,30}\bno (me )?(llega|llego|aparece)\b/.test(st) ||
        /\bi didn'?t (get|receive) (the |a |my )?(verification )?code\b|\b(code|verification code) (is )?not (arriving|coming)\b|\bnever got the code\b/.test(st) ||
        /\bforgot (my )?password\b|\bcan'?t (log in|sign in|access)\b|\bhow do i (log in|sign in|access my account)\b|\baccess my account\b/.test(st));
    // CUENTA DE COMPAÑÍA (auditoría UX ronda 8): «como creo una
    // cuenta de compania para comprar con precios de compania»
    // tardó 38,5 s con 2 tarjetas ajenas; el texto salió casi
    // bien pero tarde y con productos pegados. Es gestión de
    // cuenta, no compra de producto: el registro web queda
    // PENDIENTE y la aprobación es manual tras verificar que es
    // una compañía real del giro; aprobada, la compañía inicia
    // sesión y ve sus precios de compañía.
    const companyAccountTopic =
      /\b(cuenta|registr\w*|crear|abrir|abro|creo)\b[^.?!]{0,40}\b(compania|empresa|business|company)\b/.test(st) ||
      /\b(compania|empresa)\b[^.?!]{0,40}\b(cuenta|registr\w*)\b/.test(st) ||
      /\bcompany account\b|\bbusiness account\b/.test(st);
    // VIGENCIA DE LA COTIZACIÓN (auditoría UX ronda 9,
    // 2026-12-16): «la cotizacion que descargue del carrito
    // cuanto tiempo vale» no era tema de ninguna puerta: tardó
    // 43,0 s por el camino largo y el modelo INVENTÓ «30 días»,
    // cuando la cotización real del carrito (PDF y código,
    // CART_QUOTE_VALID_DAYS) vale 15 días. Un dato de vigencia
    // inventado es un compromiso falso con el cliente: puerta
    // determinista con el dato exacto.
    const quoteValidityTopic =
      /\bcotiz\w*\b[^.?!]{0,40}\b(vale|validez|vigenc\w*|dura|duracion|expir\w*|venc\w*|cuanto tiempo|hasta cuando)\b/.test(st) ||
      /\b(cuanto tiempo|cuanto dura|hasta cuando)\b[^.?!]{0,30}\b(cotiz\w*|presupuesto)\b/.test(st) ||
      /\bquote\b[^.?!]{0,40}\b(valid|expire\w*|expiry|how long)\b/.test(st) ||
      /\bhow long\b[^.?!]{0,30}\bquote\b/.test(st);
    // PAGO PARCIAL (auditoría UX ronda 12, 2026-12-16): «puedo
    // pagar la mitad ahora y la mitad cuando recoja» tardó 26,0 s
    // con 6 tarjetas y «puedo pagar una parte ahora y el resto
    // despues» 23,6 s con 6 tarjetas, por el camino largo; la
    // forma en inglés («can i pay half now and half later»)
    // respondía en 1,5 s. Pagar en partes es política de pago:
    // la vía documentada es Shop Pay Installments (4 pagos sin
    // intereses en compras de $50 o más); un arreglo distinto
    // (mitad ahora y mitad al recoger) no consta documentado y
    // lo revisa un asesor, sin prometerlo.
    const partialPaymentTopic =
      /\bpagar\b[^.?!]{0,35}\b(la mitad|una parte|parcial\w*)\b/.test(st) ||
      /\b(la mitad|una parte)\b[^.?!]{0,35}\b(ahora|primero|al recoger|cuando recoja|despues)\b/.test(st) ||
      /\bpago parcial\b|\bpartial payment\b|\bpay (half|part)\b[^.?!]{0,30}\b(now|later)\b/.test(st);
    // INSTALACIÓN EN SÁBADO / FIN DE SEMANA (auditoría UX ronda
    // 12, 2026-12-16): «instalan los sabados o solo entre
    // semana» tardó 42,8 s con 4 tarjetas y «trabajan los fines
    // de semana para instalar» 32,3 s con 2 tarjetas; en inglés
    // «do you install on saturdays» respondió «no tengo
    // información», que es FALSO: la tienda y sus instalaciones
    // son de lunes a viernes, 8 AM a 5 PM, dato documentado en
    // las políticas (horario y estimado en sitio). Preguntar el
    // día de instalación es política de servicio, no compra.
    const installScheduleTopic =
      /\b(instalan|instala|instalacion\w*|hacen instalaciones|trabajan|trabaja|atienden)\b[^.?!]{0,45}\b(sabados?|domingos?|fines de semana|fin de semana)\b/.test(st) ||
      /\b(sabados?|domingos?|fines de semana|fin de semana)\b[^.?!]{0,45}\b(instalan|instala|instalacion\w*|trabajan|atienden)\b/.test(st) ||
      /\b(install|installation|installations|work|open)\b[^.?!]{0,45}\b(saturdays?|sundays?|weekends?)\b/.test(st) ||
      /\b(saturdays?|sundays?|weekends?)\b[^.?!]{0,45}\b(install|installation|work)\b/.test(st) ||
      /\bdo you install on\b/.test(st);
    // PRECIOS PARA INSTALADORES / MAYORISTAS (auditoría UX
    // ronda 13, 2026-12-16): «tienen precios para instaladores
    // independientes» respondió «No tengo información» (17,8 s)
    // y «do you have installer pricing» lo mismo en inglés con
    // 6 tarjetas (12,1 s), cuando la respuesta SÍ está
    // documentada y es la misma de la cuenta de compañía: los
    // instaladores y revendedores se registran como cuenta de
    // compañía y, aprobada, ven sus precios de compañía. Las
    // formas con la palabra «instalador» a secas («soy
    // instalador, como consigo precios de mayorista», 36,6 s;
    // «quiero comprar como instalador para revender», 24,1 s)
    // salían bien pero por el camino largo. La señal exige
    // instalador/revendedor PAREADO con precio, mayoreo,
    // reventa o registro, para no secuestrar preguntas ajenas
    // («necesito un instalador para mi casa» no trae precio).
    const installerPricingTopic =
      /\b(instalador\w*|installer\w*|revendedor\w*|reseller\w*)\b[^.?!]{0,45}\b(precio\w*|mayoreo|mayorista\w*|descuento\w*|revender|reventa|resell|resale|registr\w*|cuenta|pricing|wholesale)\b/.test(st) ||
      /\b(precio\w*|pricing)\b[^.?!]{0,35}\b(instalador\w*|installer\w*|mayorista\w*)\b/.test(st) ||
      /\bprecios? (de|para) (mayorista\w*|instalador\w*|revendedor\w*)\b|\bwholesale pricing\b|\breseller pricing\b|\binstaller pricing\b/.test(st);
    // ZONA DE SERVICIO, FORMAS QUE LA CLÁUSULA GENERAL NO
    // CUBRÍA (auditoría UX ronda 13, 2026-12-16): la cláusula
    // de zona («instalan…en», «hacen instalaciones en») sí
    // respondía «instalan camaras en orlando» en 1,9 s, pero
    // (a) «dan servicio de instalacion en naples florida» no
    // trae ese verbo y cayó a la búsqueda (11,5 s, 3 tarjetas,
    // «no tengo información específica»); (b) «venden e
    // instalan camaras en orlando» trae señal de compra
    // («venden…camaras») y la señal bloqueaba la puerta (12,8 s,
    // 6 tarjetas, sin responder ni la venta ni la zona); y
    // (c) «do you install cameras in orlando» no calza con
    // «install in» por el producto en medio (14,2 s, 6
    // tarjetas). Preguntar dónde instala la tienda es política
    // de servicio aunque el mensaje también mencione la venta:
    // la respuesta cubre las dos partes (venta y envío a todo
    // EE. UU. y Puerto Rico; instalación solo en las zonas
    // documentadas). Las formas son específicas y excluyen la
    // cláusula relativa de producto («camaras que se instalan
    // en la pared» no entra: no trae verbo de la tienda).
    const serviceAreaTopic =
      /\bservicio de instalacion\b|\binstallation service\b|\bzona de servicio\b|\barea de servicio\b|\bservice area\b/.test(st) ||
      /\b(dan|ofrecen|prestan|brindan)\b[^.?!]{0,20}\bservicio\b[^.?!]{0,35}\ben\b/.test(st) ||
      (/\b(venden|ofrecen|hacen)\b[^.?!]{0,25}\binstal\w*\b[^.?!]{0,40}\ben\b/.test(st) && !/\bque\b/.test(st)) ||
      /\bdo you install\b|\bcan you install\b[^.?!]{0,40}\bin\b/.test(st);
    // SOLICITUD DEL SERVICIO DE INSTALACIÓN (auditoría UX
    // ronda 13, 2026-12-16): pedir que la tienda instale no
    // calzaba con ninguna puerta (la de precio de instalación
    // exige el «cuánto») y caía a la búsqueda de productos:
    // «quiero que me instalen 4 camaras en mi casa» (13,3 s,
    // 6 tarjetas), «necesito instalacion de camaras en mi
    // casa» (15,0 s, 6 tarjetas) y «ustedes instalan las
    // camaras que venden» (7,9 s, 6 tarjetas) volcaron cámaras
    // baratas sin mencionar el servicio. Lo peor: «busco quien
    // me instale unas camaras en mi negocio» respondió «No
    // puedo ofrecerte instalación directamente» (8,1 s), que
    // es FALSO: la instalación con técnicos propios es el
    // servicio central de la tienda, con estimado gratuito en
    // sitio. La señal pide el servicio (que me instalen,
    // necesito instalación, busco quien instale, ustedes
    // instalan) y excluye el atributo de producto («camara
    // facil de instalar», «que se instalan en la pared»), que
    // sigue en la vía de producto.
    const installServiceTopic =
      !/\bfacil de instalar\b|\beasy to install\b|\bque se instal\w*\b|\binstalar yo\b/.test(st) &&
      (/\b(quiero|necesito|busco|quisiera|requiero)\b[^.?!]{0,35}\b(instal\w*)\b/.test(st) ||
        /\bme (instalen|instale|instalas|instalaria\w*)\b/.test(st) ||
        /\bustedes\b[^.?!]{0,20}\binstal\w*\b/.test(st) ||
        /\binstalan\b[^.?!]{0,30}\bque venden\b/.test(st) ||
        /\bservicio de instalacion\b|\binstallation service\b/.test(st) ||
        /\bi (need|want)\b[^.?!]{0,30}\binstallation\b|\blooking for\b[^.?!]{0,35}\binstall\w*\b/.test(st));
    // COMPRA COMO INVITADO (auditoría UX ronda 13,
    // 2026-12-16): «puedo comprar sin registrarme en la
    // pagina» tardó 32,5 s por el camino largo y «can i check
    // out as a guest without an account» 42,3 s con 1 tarjeta
    // ajena, con el texto correcto. El hecho está verificado
    // en el propio flujo de la tienda: el checkout crea la
    // sesión de pago sin sesión de cliente (el pago es como
    // invitado; la cuenta solo hace falta para ver precios de
    // compañía o el historial en el perfil). Comprar es el
    // paso final del recorrido: no puede pagar el camino
    // largo ni salir con tarjetas pegadas.
    const guestCheckoutTopic =
      /\b(comprar|pagar|compra|checkout|check out)\b[^.?!]{0,40}\b(sin (registrarme|registrar|registro|cuenta)|como invitado|de invitado|sin crear( una)? cuenta)\b/.test(st) ||
      /\b(sin registrarme|sin registro|como invitado|compra como invitado|guest checkout|as a guest|without (an? )?(account|registering|registration)|without creating an account)\b/.test(st);
    // CAMBIAR UN PRODUCTO POR OTRO (auditoría UX ronda 14,
    // 2026-12-16): «puedo cambiar un producto por otro
    // diferente» tardó 31,8 s con 4 tarjetas ajenas y «can i
    // exchange a product for a different one» 37,1 s con 5
    // tarjetas, por el camino largo: no calzaba con la puerta
    // de devoluciones (no trae «devolver») ni con la de cambio
    // de PEDIDO (no nombra pedido/orden/compra). Cambiar un
    // PRODUCTO ya comprado por otro es gestión de devolución,
    // no una compra nueva: lo documentado es la devolución
    // dentro de 1 mes con la tienda; el cambio por otro modelo
    // no es un proceso separado documentado y lo coordina un
    // asesor. La señal exige cambiar/intercambiar PAREADO con
    // producto/artículo/equipo (o «exchange» en inglés), para
    // no secuestrar «cambiar la contraseña» ni compras.
    // PLAZO DE INSTALACIÓN TRAS LA COMPRA (auditoría UX ronda
    // 15, 2026-12-16): «cuanto tardan en instalar despues de
    // que compro el equipo» tardó 38,3 s con 4 tarjetas ajenas
    // y una respuesta vaga que no ponía por delante lo
    // documentado: el estimado gratuito en sitio se agenda
    // normalmente al día siguiente y la instalación se coordina
    // con un asesor. No trae el «cuánto cobran» de la puerta de
    // precio ni el verbo de solicitud de installServiceTopic:
    // pregunta CUÁNDO/CUÁNTO TARDA, que es política de servicio.
    const installTimingTopic =
      /\b(cuanto|cuanta|que|cuando)\b[^.?!]{0,30}\b(tardan|tarda|demora|demoran|tiempo|plazo)\b[^.?!]{0,35}\binstal\w*\b/.test(st) ||
      /\b(cuanto|cuanta)\b[^.?!]{0,20}\b(tiempo|tarda|demora)\b[^.?!]{0,20}\b(la )?instalacion\b/.test(st) ||
      /\bdespues de (comprar|que compro|la compra)\b[^.?!]{0,40}\binstal\w*\b/.test(st) ||
      /\bhow (long|soon)\b[^.?!]{0,35}\binstall\w*\b/.test(st) ||
      /\bwhen do you install\b/.test(st);
    const productExchangeTopic =
      /\b(cambi\w*|intercambi\w*)\b[^.?!]{0,35}\b(producto\w*|articulo\w*|equipo\w*|camara\w*|item)\b/.test(st) ||
      /\b(producto\w*|articulo\w*|equipo\w*)\b[^.?!]{0,35}\bpor (otro|otra|un|una)\b/.test(st) ||
      /\bexchange\b[^.?!]{0,35}\b(product|item|camera|device|for)\b/.test(st) ||
      /\b(swap|trade in)\b[^.?!]{0,25}\b(product|item|for)\b/.test(st);
    // IMPUESTOS EN EL PRECIO (auditoría UX ronda 16,
    // 2026-12-16): «los precios de la pagina ya incluyen los
    // taxes o se paga impuesto aparte» tardó 47,4 s por el
    // camino largo, con el texto correcto pero sin puerta. El
    // dato está documentado en los Términos de la tienda (§4):
    // los precios se muestran en USD y los impuestos aplicables
    // se calculan y se muestran antes de confirmar el pago.
    const taxTopic =
      /\b(precios?|precio)\b[^.?!]{0,40}\b(incluy\w*|incluid\w*|impuestos?|taxes?|tax)\b/.test(st) ||
      /\b(incluy\w*|incluid\w*)\b[^.?!]{0,25}\b(impuestos?|tax|taxes)\b/.test(st) ||
      /\b(impuestos?|sales tax|taxes)\b[^.?!]{0,35}\b(precio\w*|pagar|pago|inclu\w*|aparte|checkout|total|compra)\b/.test(st) ||
      /\bdo prices include tax\b|\bare taxes included\b|\btax included\b|\bprice include tax\b/.test(st) ||
      // La forma EN real de la verificación de esta ronda («do
      // the prices on the site include tax or is tax paid
      // separately», 45,8 s en la primera verificación) no
      // calzaba: «tax» singular no estaba en la alternación y
      // «do prices include tax» no es la frase exacta por el
      // «the» intercalado. Precio/tax pareados en inglés:
      /\bprices?\b[^.?!]{0,40}\b(includ\w*|tax|taxes)\b/.test(st) ||
      /\btax\b[^.?!]{0,35}\b(includ\w*|paid|pay|separate\w*|checkout|total)\b/.test(st);
    // PROBLEMA DE COBRO: DOBLE COBRO Y TARJETA RECHAZADA
    // (auditoría UX ronda 16, 2026-12-16): «me cobraron dos
    // veces el mismo pedido» tardó 43,4 s con 4 tarjetas ajenas
    // y una respuesta de estado de pedido que no era la
    // pregunta; «mi tarjeta fue rechazada al pagar» tardó
    // 39,2 s con 5 tarjetas de ACCESO pegadas por la palabra
    // «tarjeta». Un problema de cobro es gestión de pago, no
    // compra: la mecánica documentada es la retención temporal
    // (al pagar solo hay retención; el cobro se hace cuando la
    // tienda confirma y despacha, y si el pedido no puede
    // completarse la retención se libera), y el caso concreto
    // lo revisa un asesor.
    const doubleChargeTopic =
      /\b(cobr\w*|carg\w*)\b[^.?!]{0,30}\b(dos veces|doble|duplicad\w*)\b/.test(st) ||
      /\b(doble cobro|cobro duplicado|cargo duplicado|charged twice|double charge|duplicate charge)\b/.test(st) ||
      /\bcharged\b[^.?!]{0,20}\b(twice|two times)\b/.test(st);
    const declinedCardTopic =
      /\b(tarjeta|card)\b[^.?!]{0,30}\b(rechaz\w*|declin\w*|no paso|no pasa|deneg\w*)\b/.test(st) ||
      /\b(rechaz\w*|declin\w*)\b[^.?!]{0,30}\b(tarjeta|card|pago|payment|compra)\b/.test(st) ||
      /\bcard (was |got )?declined\b|\bpayment (was |got )?declined\b|\bdeclined card\b/.test(st);
    // ERROR EN EL CHECKOUT / NO PUEDO COMPLETAR LA COMPRA
    // (auditoría UX ronda 18, 2026-12-16): «el checkout me da
    // error y no me deja pagar» tardó 35,8 s y «no me deja
    // completar la compra en la pagina que hago» 35,5 s, ambos
    // con un «no tengo información» en el paso final del
    // recorrido de compra, el peor momento para perder al
    // cliente. Es la clase hermana de la tarjeta rechazada:
    // problema de pago, no búsqueda de producto. La salida
    // documentada: revisar datos, probar otra tarjeta o Shop
    // Pay, reintentar, y un asesor ayuda a completar la compra
    // por WhatsApp o al 786-395-1076.
    const checkoutProblemTopic =
      /\b(checkout|pago|compra|pedido|orden)\b[^.?!]{0,30}\b(error|falla|fallo|problema|no me deja|no funciona|no sirve)\b/.test(st) ||
      /\b(error|falla|fallo)\b[^.?!]{0,25}\b(al pagar|en el pago|en el checkout|en la compra|pagar|checkout)\b/.test(st) ||
      /\bno me deja\b[^.?!]{0,25}\b(pagar|comprar|completar|terminar|finalizar)\b/.test(st) ||
      /\bno (puedo|logro)\b[^.?!]{0,25}\b(completar|terminar|finalizar|hacer)\b[^.?!]{0,20}\b(compra|pago|pedido|orden)\b/.test(st) ||
      /\bcheckout\b[^.?!]{0,20}\b(error|not working|won'?t work|fails?|problem|issue)\b/.test(st) ||
      /\bcan'?t (complete|finish|check ?out)\b|\bunable to (pay|check ?out|complete (my )?(purchase|order))\b|\bcheckout (is )?not working\b/.test(st);
    // PAGO CON DOS TARJETAS (auditoría UX ronda 18,
    // 2026-12-16): la forma larga «puedo pagar con dos
    // tarjetas diferentes una misma compra» tardó 26,0 s y
    // volcó 6 tarjetas de producto, aunque el dato es el de la
    // mecánica de pago documentada (en línea se paga con UNA
    // tarjeta o con Shop Pay; dividir entre dos tarjetas lo
    // revisa un asesor). La pareja dos/tarjetas + pago protege
    // «lectores de tarjetas» (sin número ni verbo de pago no
    // entra).
    const splitPaymentTopic =
      /\b(pagar|pago|pay|payment)\b[^.?!]{0,35}\b(dos|2|two)\b[^.?!]{0,15}\b(tarjetas?|cards?)\b/.test(st) ||
      /\b(dos|2|two)\b[^.?!]{0,15}\b(tarjetas?|cards?)\b[^.?!]{0,30}\b(pagar|pago|compra|pay|payment|checkout)\b/.test(st) ||
      /\bsplit (the )?(payment|pay)\b|\bpago dividido\b|\bdividir el pago\b/.test(st);
    // IDIOMA DE ATENCIÓN (auditoría UX ronda 18, 2026-12-16):
    // «hablan espanol en la tienda» tardó 10,0 s, dijo «no
    // tengo información» y pegó 2 tarjetas ajenas. La tienda
    // atiende en español e inglés: su propio sitio y este chat
    // funcionan en ambos idiomas, es un hecho del servicio, no
    // una búsqueda de producto.
    const languageTopic =
      /\b(hablan|hablas|atienden|atiende|atencion)\b[^.?!]{0,20}\b(espanol|ingles|spanish|english)\b/.test(st) ||
      /\bhablan espanol\b|\bdo you speak\b[^.?!]{0,15}\b(spanish|english)\b|\bspeak spanish\b/.test(st);
    // MANTENIMIENTO (auditoría UX ronda 16, 2026-12-16):
    // «hacen mantenimiento de camaras ya instaladas» volcó 6
    // tarjetas de cámaras baratas (11,0 s) sin responder, cuando
    // el mantenimiento SÍ es un servicio publicado de la tienda
    // (sección de servicios: «Mantenimiento — Revisiones y
    // soporte técnico»; la página de servicios lo lista junto a
    // la instalación en Florida). Pedir mantenimiento de un
    // sistema ya instalado es servicio, no compra de producto.
    const maintenanceTopic =
      /\b(hacen|ofrecen|dan|tienen|hay|necesito|quiero|busco|servicio de)\b[^.?!]{0,25}\bmantenimiento\b/.test(st) ||
      /\bmantenimiento\b[^.?!]{0,35}\b(camara\w*|sistema\w*|alarma\w*|equipo\w*|instalad\w*)\b/.test(st) ||
      /\bdo you (offer|do|provide)\b[^.?!]{0,20}\bmaintenance\b/.test(st) ||
      /\bmaintenance\b[^.?!]{0,35}\b(camera\w*|system\w*|alarm\w*|installed)\b/.test(st);
    // COTIZACIÓN POR CORREO (auditoría UX ronda 16,
    // 2026-12-16): «me pueden mandar la cotizacion por correo
    // electronico» tardó 30,2 s con 5 tarjetas ajenas; el texto
    // acertó (el chat no envía correos) pero tarde y con
    // productos pegados. La cotización formal documentada es el
    // PDF que el propio cliente descarga del carrito (vale 15
    // días); un asesor por WhatsApp puede ayudar con el envío.
    const quoteByEmailTopic =
      /\b(mandar|manden|mandarme|enviar|envien|enviarme|pasar|pasen)\b[^.?!]{0,35}\b(cotiz\w*|presupuesto|quote)\b[^.?!]{0,35}\b(correo|email|e-mail|mail)\b/.test(st) ||
      /\b(cotiz\w*|presupuesto)\b[^.?!]{0,30}\bpor (correo|email|e-mail)\b/.test(st) ||
      /\bsend\b[^.?!]{0,30}\bquote\b[^.?!]{0,30}\b(email|mail)\b/.test(st) ||
      /\bemail me\b[^.?!]{0,25}\bquote\b/.test(st);
    // CAMBIO DEL CORREO DE LA CUENTA (auditoría UX ronda 16,
    // 2026-12-16): «quiero cambiar el correo de mi cuenta por
    // otro» tardó 23,9 s con 3 tarjetas ajenas. Es gestión de
    // cuenta: el acceso es por código de 6 dígitos enviado al
    // correo de la cuenta (sin contraseñas) y no hay un paso
    // autoservicio documentado para cambiar ese correo; lo
    // actualiza un asesor. La guarda exige correo + cuenta para
    // no secuestrar «cambiar la contraseña de mi camara» ni
    // compras.
    const accountEmailTopic =
      /\b(cambi\w*|actualiz\w*|modific\w*)\b[^.?!]{0,30}\b(correo|email|e-mail)\b[^.?!]{0,30}\b(cuenta|account)\b/.test(st) ||
      /\b(correo|email)\b[^.?!]{0,20}\bde mi cuenta\b/.test(st) ||
      /\b(change|update)\b[^.?!]{0,25}\b(email|e-mail)\b[^.?!]{0,30}\b(account|my)\b/.test(st) ||
      /\bchange my email\b|\bupdate my email\b/.test(st);
    // COMPRA MÍNIMA (auditoría UX ronda 16, 2026-12-16): «hay
    // un minimo de compra para pedir en linea» tardó 29,2 s con
    // 2 tarjetas ajenas y una afirmación del modelo sin línea
    // documentada. El hecho se verificó en el propio flujo de
    // la tienda en esta ronda: el checkout crea la sesión de
    // pago para UN solo producto de $1,85 (el esquema de la
    // sesión no tiene piso de monto); el umbral de $149 es el
    // beneficio de envío gratis del cliente final, no un
    // mínimo de compra.
    const minimumPurchaseTopic =
      /\bminimo de compra\b|\bcompra minima\b|\bminimum (purchase|order)\b|\bminimum order amount\b|\bis there a minimum\b/.test(st) ||
      /\bminimo\b[^.?!]{0,30}\b(comprar|compra|pedir|pedido|ordenar|order)\b/.test(st);
    // COPIA DEL RECIBO / FACTURA (auditoría UX ronda 16,
    // 2026-12-16): «necesito una copia de mi recibo de la
    // compra que hice» tardó 34,0 s con 1 tarjeta ajena; el
    // texto acertó por el camino largo (cada compra genera su
    // factura con los datos del comprador, dato documentado en
    // las políticas). La palabra «recibo» no calzaba con la
    // puerta de facturación, que solo conocía factura/invoice/
    // comprobante. Pedir la copia del recibo es gestión de una
    // compra ya hecha: la vía es la consulta de pedidos (número
    // de orden + correo) o el asesor.
    const receiptTopic =
      /\b(copia|duplicado)\b[^.?!]{0,25}\b(recibo|factura|invoice|receipt)\b/.test(st) ||
      /\brecibo\b[^.?!]{0,25}\b(de compra|de mi compra|de la compra)\b/.test(st) ||
      /\b(copy|duplicate)\b[^.?!]{0,20}\b(receipt|invoice)\b/.test(st) ||
      /\bmy receipt\b|\bmi recibo\b/.test(st);
    // CORREO DE CONFIRMACIÓN QUE NO LLEGÓ (auditoría UX
    // ronda 17, 2026-12-16): «no me llego el correo de
    // confirmacion de mi compra» tardó 34,2 s con 2 tarjetas
    // ajenas y una respuesta de estado de pedido que no
    // respondía lo del correo; en inglés tardó 50,2 s con 2
    // tarjetas. Es gestión de una compra ya hecha: revisar
    // spam/promociones, consultar el pedido con número de
    // orden y correo de la compra, y el asesor puede localizar
    // la orden con el correo de la compra si el cliente no
    // tiene el número a mano. Sin inventar estados.
    const confirmationEmailTopic =
      /\b(correo|email|e-mail|mail)\b[^.?!]{0,30}\bconfirmaci\w*\b/.test(st) ||
      /\bconfirmaci\w*\b[^.?!]{0,30}\b(correo|email|e-mail|mail)\b/.test(st) ||
      /\bconfirmation (email|mail|e-mail)\b/.test(st) ||
      /\bno (recibi|me llego|llego)\b[^.?!]{0,25}\b(correo|email|mail)\b[^.?!]{0,35}\b(compra|pedido|orden|confirmaci\w*)\b/.test(st) ||
      /\bi didn'?t (get|receive)\b[^.?!]{0,25}\bconfirmation\b/.test(st);
    // ¿TIENEN WHATSAPP? (auditoría UX ronda 17, 2026-12-16):
    // «tienen whatsapp para escribirles» tardó 22,1 s por el
    // camino largo con el texto correcto. Preguntar por el
    // canal de WhatsApp es gestión de contacto, no compra: la
    // tienda atiende por WhatsApp con asesores humanos (es la
    // vía de handoff de este mismo chat) y por teléfono al
    // 786-395-1076, lunes a viernes de 8 AM a 5 PM.
    const whatsappTopic =
      /\b(tienen|hay|tiene|usan|atienden por|escribo por|escribirles por)\b[^.?!]{0,20}\bwhatsapp\b/.test(st) ||
      /\bnumero de whatsapp\b|\bwhatsapp number\b/.test(st) ||
      /\bdo you have whatsapp\b|\bcan i (text|message|write)\b[^.?!]{0,20}\bwhatsapp\b/.test(st) ||
      /\bpuedo escribir\b[^.?!]{0,20}\bwhatsapp\b/.test(st);
    // TARJETAS DE REGALO (definición de Jose, 2026-12-16): la
    // tienda NO vende tarjetas de regalo por ahora. Sin puerta,
    // «tienen targetas de regalo?» (con la falta de ortografía
    // del dictado) caía a la búsqueda y pegaba tarjetas de
    // ACCESO por la palabra «tarjeta». La alternación cubre la
    // falta habitual «targeta».
    const giftCardTopic =
      /\b(tarjetas?|targetas?)\s+de\s+regalo\b|\btarjetas?\s+regalo\b|\bgift\s?cards?\b/.test(st);
    // PARQUEO (definición de Jose, 2026-12-16): SÍ hay parqueo
    // para clientes frente a la tienda. Solo entra por la vía
    // policyTopic (con la guarda de señal de compra): «quiero
    // camaras para un parqueo grande» es un pedido de cámaras
    // para un estacionamiento, no esta pregunta, y trae señal
    // de compra que lo deja fuera.
    const parkingTopic =
      /\bparqueo\b|\bestacionamiento\b|\bparking\b|\baparcar\b|\bestacionar\b|\bdonde (parqueo|estaciono|aparco)\b|\bwhere (can i|to) park\b|\bpark my car\b/.test(st);
    // EQUIPOS USADOS (definición de Jose, 2026-12-16): la
    // tienda NO vende equipos usados ni reacondicionados, todo
    // es nuevo con garantía. «venden camaras usadas» trae señal
    // de compra literal (venden + camaras), así que este tema
    // va también en la lista explícita de la condición, como el
    // de mantenimiento: la pregunta ES por la condición del
    // equipo, no una compra de cámaras nuevas.
    const usedEquipmentTopic =
      /\b(equipos?|camaras?|productos?|grabador\w*|alarmas?|kits?|cameras?|equipment|products?)\b[^.?!]{0,25}\b(usad\w*|reacondicionad\w*|used|refurbished)\b/.test(st) ||
      /\b(usad\w*|reacondicionad\w*)\b[^.?!]{0,20}\b(equipos?|camaras?|productos?|equipment|products?)\b/.test(st) ||
      /\bsegunda mano\b|\bsecond hand\b|\brefurbished\b|\bused equipment\b/.test(st);
    // APARTADO (definición de Jose, 2026-12-16): la tienda NO
    // aparta productos; la alternativa documentada es Shop Pay
    // Installments (4 pagos sin intereses desde $50). La
    // alternación enumera las formas de «apartar» para no
    // secuestrar «apartamento».
    const layawayTopic =
      /\b(apartar|apartado|apartada|apartados|apartadas|apartame|apartan|apartas|aparten|apartarlo|apartarla|apartarme)\b/.test(st) ||
      /\blayaway\b|\blay away\b/.test(st) ||
      /\bput\b[^.?!]{0,15}\bon hold\b|\bhold\b[^.?!]{0,20}\b(product|item|for me)\b/.test(st);
    const policyTopic =
      confirmationEmailTopic ||
      whatsappTopic ||
      giftCardTopic ||
      checkoutProblemTopic ||
      splitPaymentTopic ||
      languageTopic ||
      parkingTopic ||
      usedEquipmentTopic ||
      layawayTopic ||
      taxTopic ||
      doubleChargeTopic ||
      declinedCardTopic ||
      maintenanceTopic ||
      quoteByEmailTopic ||
      accountEmailTopic ||
      minimumPurchaseTopic ||
      receiptTopic ||
      installTimingTopic ||
      productExchangeTopic ||
      guestCheckoutTopic ||
      orderStatusTopic ||
      orderCancelTopic ||
      orderChangeTopic ||
      storeVisitTopic ||
      humanTopic ||
      callbackTopic ||
      supportTopic ||
      accountAccessTopic ||
      companyAccountTopic ||
      quoteValidityTopic ||
      partialPaymentTopic ||
      installScheduleTopic ||
      paymentMethodTopic ||
      /\bgarantia\b|\bwarranty\b/.test(st) ||
      /\bmonitoreo\b|\bmonitoring\b/.test(st) ||
      /\bestimados?\b|\bestimates?\b/.test(st) ||
      /\benvios?\b|\benvi\w*\b|\bshipping\b|\bships?\b|\bshipped\b|\bdeliver\w*\b|\bentreg\w*\b|\bdespach\w*\b/.test(st) ||
      /\bdevolucion\w*\b|\bdevuelv\w*\b|\bdevolv\w*\b|\breembols\w*\b|\bregres\w*\b|\breturns?\b|\brefund\b/.test(st) ||
      // Producto que LLEGA DAÑADO o no funciona al llegar
      // (auditoría UX 2026-12-14): «si la camara me llega danada
      // que hago» no calzaba con ningún tema y se enrutaba a
      // búsqueda, saliendo con 6 tarjetas de cámaras en vez de la
      // política de devoluciones/garantía que responde la pregunta.
      /\bdanad\w*\b|\bdefectuos\w*\b|\bdamaged\b|\bdefective\b|\bllego (rota|roto|danada|danado|mal)\b|\bno (funciona|sirve|prende|enciende)\b|\bdoesn'?t work\b|\bstopped working\b|\barrived (damaged|broken)\b/.test(st) ||
      // Facturación (auditoría UX 2026-12-14): «necesito una
      // factura con el nombre de mi empresa» tampoco calzaba y el
      // modelo terminó ofreciendo placas de nombre de CAME por la
      // palabra «nombre». Es un tema administrativo, no un producto.
      /\bfactura\w*\b|\binvoice\b|\bcomprobante\b/.test(st) ||
      // «abren/cierran» como HORARIO de la tienda («¿cuándo
      // abren?»): la guarda de objeto directo lo separa de «abren
      // LA PUERTA», que es alguien abriendo una puerta, no el
      // horario: «el que detecta cuando abren la puerta» caía en
      // esta puerta de políticas y el chat negaba el contacto
      // magnético que sí vende (causa raíz hallada con depuración
      // en producción, entrenamiento 2026-12-15).
      /\bhorarios?\b|\bhours\b|\b(abren|cierran)\b(?!\s+(la|el|una|un)\s+(puerta|ventana|porton))|\ba que hora\b/.test(st) ||
      /\bdireccion\b|\bdonde (estan|queda|se encuentran)\b|\bubicados\b|\baddress\b/.test(st) ||
      /\breten\w*\b|\bhold\b/.test(st) ||
      /\bcuotas\b|\bfinanc\w*\b|\bpagos? a plazos\b|\bpagar a plazos\b|\binstallments\b/.test(st) ||
      /\bshop pay\b/.test(st) ||
      // Mecánica de pago de la tienda en línea (batería de
      // negocio 2026-12-15): «me cargan la tarjeta de una vez o
      // como es el pago?» no calzaba con ningún tema y la palabra
      // «tarjeta» lo enrutaba a las tarjetas de ACCESO (producto),
      // pegando 6 tarjetas de acceso a la explicación (correcta)
      // de la retención. Cómo se paga es política, no producto.
      /\bcomo (es el pago|pago|se paga|pagar)\b|\bformas? de pago\b|\bmetodos? de pago\b|\bpayment methods?\b|\bhow (do i|can i|to) pay\b|\b(cargan|cobran|descuentan)\b[^.?!]{0,25}\btarjeta\b|\btarjeta\b[^.?!]{0,25}\b(de una vez|cargan|cobran)\b/.test(st) ||
      // Recogida en tienda: la raíz «recog-» no cubre ni la
      // conjugación correcta «recojo» ni el error ortográfico
      // más común del cliente, «recojer» (ambas empiezan con
      // «recoj-»): «puedo recojer mi pedido hoy en la tienda?»
      // caía al camino largo, tardaba ~20-38 s, no daba la
      // dirección y pegaba una tarjeta ajena (ronda UX 23,
      // 2026-12-17; la misma frase ya había fallado en las
      // rondas nocturnas 4 y 5 con historial).
      /\brecog\w*\b|\brecoj\w*\b|\bpickup\b|\bpick up\b/.test(st) ||
      // Zona de servicio: el cliente nombra el LUGAR tras el
      // objeto («instalan camaras en orlando?»), no pegado al
      // verbo: la forma adyacente «instalan en» no calzaba y la
      // pregunta de INSTALACIÓN caía a la búsqueda de productos,
      // enseñando kits sin decir que Orlando no es zona de
      // servicio (batería de negocio 2026-12-15).
      /\bzona de servicio\b|\bservice area\b|\binstalan\b[^.?!]{0,30}\ben\b|\bhacen instalaciones en\b|\binstall in\b/.test(st);
    const buySignal =
      /\b(quiero|necesito|busco|comprar|compro|recomiendas?|recomiendame|muestrame|ensename|venden|tienen|hay)\b[^.?!]{0,60}\b(camaras?|kits?|grabador\w*|nvr|dvr|xvr|alarmas?|sensores?|fuentes?|discos?|switch\w*|barreras?|motores?|portero\w*|domos?|bullet|turret|ptz|panel\w*)\b/.test(
        st,
      ) || /\b\d+\s?(mp|megapixeles)\b/.test(st);
    if ((policyTopic && !buySignal) || orderChangeTopic || storeVisitTopic || humanTopic || callbackTopic || supportTopic || accountAccessTopic || companyAccountTopic || quoteValidityTopic || partialPaymentTopic || installScheduleTopic || installerPricingTopic || serviceAreaTopic || installServiceTopic || guestCheckoutTopic || productExchangeTopic || installTimingTopic || taxTopic || doubleChargeTopic || declinedCardTopic || maintenanceTopic || quoteByEmailTopic || accountEmailTopic || minimumPurchaseTopic || receiptTopic || confirmationEmailTopic || whatsappTopic || giftCardTopic || usedEquipmentTopic || layawayTopic || checkoutProblemTopic || splitPaymentTopic) {
      let note =
        locale === "en"
          ? "NOTE: the customer is asking about a STORE POLICY or SERVICE (warranty, monitoring, estimates, shipping, returns, hours, address, payments), NOT about a product. Answer ONLY with the STORE POLICIES from this prompt, briefly and directly. Do not mention products or product prices in this reply."
          : "NOTA: el cliente pregunta por una POLÍTICA o un SERVICIO de la tienda (garantía, monitoreo, estimados, envíos, devoluciones, horarios, dirección, pagos), NO por un producto. Responde SOLO con los datos de las POLÍTICAS DE LA TIENDA de este prompt, de forma breve y directa. No menciones productos ni precios de productos en esta respuesta.";
      // TARIFA DE MONITOREO SEGÚN EL CONTEXTO (auditoría ronda 2):
      // «si pongo alarma en mi taller…» recibía la tarifa
      // RESIDENCIAL ($36.80) siendo un negocio: la correcta es la
      // COMERCIAL ($46.80 al mes más impuestos). La señal de
      // negocio o de casa va fijada en la nota, no a criterio del
      // modelo.
      if (/\bmonitoreo\b|\bmonitoring\b/.test(st)) {
        const businessSignal =
          /\btaller\b|\bnegocio\b|\blocal\b|\btienda\b|\boficina\b|\bcomercio\b|\bcomercial\b|\bempresa\b|\bwarehouse\b|\balmacen\w*\b|\brestaurante\b|\bshop\b|\bbusiness\b|\boffice\b|\bcompany\b/.test(
            st,
          );
        const homeSignal =
          /\bcasa\b|\bhogar\b|\bresidencia\w*\b|\bapartamento\b|\bcondo\b|\bhouse\b|\bhome\b/.test(
            st,
          );
        if (businessSignal && !homeSignal) {
          note +=
            locale === "en"
              ? " The customer is talking about a BUSINESS: the monitoring rate that applies is the COMMERCIAL one, $46.80 per month plus tax. Do NOT quote the residential rate."
              : " El cliente habla de un NEGOCIO: la tarifa de monitoreo que aplica es la COMERCIAL, $46.80 al mes más impuestos. NO des la tarifa residencial.";
        } else if (homeSignal && !businessSignal) {
          note +=
            locale === "en"
              ? " The customer is talking about a HOME: the monitoring rate that applies is the RESIDENTIAL one, $36.80 per month plus tax."
              : " El cliente habla de una CASA: la tarifa de monitoreo que aplica es la RESIDENCIAL, $36.80 al mes más impuestos.";
        } else {
          note +=
            locale === "en"
              ? " It is not clear whether it is a home or a business: mention both monitoring rates with their labels, residential $36.80 and commercial $46.80 per month plus tax."
              : " No queda claro si es casa o negocio: menciona las dos tarifas de monitoreo con su etiqueta, residencial $36.80 y comercial $46.80 al mes más impuestos.";
        }
      }
      // ESTADO DE PEDIDO (ronda 5): la nota genérica no basta,
      // porque sin el dato concreto el modelo decía «no tengo
      // información»: la salida real es la página de consulta de
      // pedidos de la propia tienda, con número de orden y el
      // correo de la compra, y el teléfono/WhatsApp como respaldo.
      if (orderStatusTopic) {
        note +=
          locale === "en"
            ? " The customer is asking about an ORDER THEY ALREADY PLACED: you cannot see live order status. Tell them they can check it on the store's order lookup page with their order number and the email used for the purchase, and that an advisor can also check it on WhatsApp or by phone at 786-395-1076. Never invent a status, a delivery date for their order, or a tracking number."
            : " El cliente pregunta por un PEDIDO QUE YA HIZO: tú no ves el estado en vivo de ningún pedido. Dile que puede consultarlo en la página de consulta de pedidos de la tienda con su número de orden y el correo de la compra, y que un asesor también puede revisarlo por WhatsApp o por teléfono al 786-395-1076. Nunca inventes un estado, una fecha de entrega de su pedido ni un número de rastreo.";
      }
      if (orderCancelTopic) {
        note +=
          locale === "en"
            ? " The customer wants to CANCEL an order they already placed. If it is a store-pickup order that is still pending, they can cancel it themselves from their profile, in the order detail. For any other order, an advisor handles the cancellation: offer WhatsApp or phone 786-395-1076 and tell them to act quickly, before the order ships. Never say you have no information about cancelling and never promise a refund outcome in chat."
            : " El cliente quiere CANCELAR un pedido que ya hizo. Si es una orden de recogida en tienda que sigue pendiente, puede cancelarla él mismo desde su perfil, en el detalle del pedido. Para cualquier otra orden, la cancelación la gestiona un asesor: ofrece WhatsApp o el teléfono 786-395-1076 y dile que lo haga pronto, antes de que la orden se despache. Nunca digas que no tienes información sobre cómo cancelar ni prometas el resultado de un reembolso en el chat.";
      }
      if (orderChangeTopic) {
        note +=
          locale === "en"
            ? " The customer wants to CHANGE or MODIFY an order they already placed and paid for. An advisor handles order changes: offer WhatsApp or phone 786-395-1076 and tell them to act quickly, before the order ships. Never say you cannot help with that and never promise that a change is guaranteed."
            : " El cliente quiere CAMBIAR o MODIFICAR un pedido que ya hizo y pagó. Los cambios de un pedido los gestiona un asesor: ofrece WhatsApp o el teléfono 786-395-1076 y dile que lo haga pronto, antes de que la orden se despache. Nunca digas que no puedes ayudar con eso ni prometas que el cambio está garantizado.";
      }
      if (storeVisitTopic) {
        note +=
          locale === "en"
            ? " The customer is asking about VISITING the physical store. Answer with the store address (11629 SW 216th St, Miami, FL 33170) and hours (Monday to Friday, 8 AM to 5 PM) from the store policies. Do not show or mention products in this reply."
            : " El cliente pregunta por VISITAR la tienda física. Responde con la dirección de la tienda (11629 SW 216th St, Miami, FL 33170) y el horario (lunes a viernes, de 8 AM a 5 PM) de las políticas de la tienda. No muestres ni menciones productos en esta respuesta.";
      }
      // RECOGIDA EN TIENDA (ronda UX 23, 2026-12-17): con la
      // puerta genérica el modelo a veces respondía solo el
      // horario y OMITÍA la dirección, que es el dato que el
      // cliente necesita para ir a recoger. La nota específica
      // exige dirección y horario siempre, como la de visita.
      // Se excluye la cancelación de recogida, que tiene su
      // propia nota (orderCancelTopic).
      const pickupAsked =
        !orderCancelTopic &&
        /\brecog\w*\b|\brecoj\w*\b|\bpickup\b|\bpick up\b/.test(st);
      if (pickupAsked) {
        note +=
          locale === "en"
            ? " The customer is asking about PICKING UP an order at the store. Answer that ANY customer can pick up at the store and ALWAYS give the address (11629 SW 216th St, Miami, FL 33170) and the hours (Monday to Friday, 8 AM to 5 PM). Do not show or mention products in this reply."
            : " El cliente pregunta por RECOGER un pedido en la tienda. Responde que CUALQUIER cliente puede recoger en la tienda y da SIEMPRE la dirección (11629 SW 216th St, Miami, FL 33170) y el horario (lunes a viernes, de 8 AM a 5 PM). No muestres ni menciones productos en esta respuesta.";
      }
      if (humanTopic) {
        note +=
          locale === "en"
            ? " The customer is asking to TALK TO A HUMAN. Say YES: a human advisor can help them right away on WhatsApp or by phone at 786-395-1076, Monday to Friday, 8 AM to 5 PM. Never say you cannot connect them with a human without offering that path, and do not show or mention products in this reply."
            : " El cliente pide HABLAR CON UN HUMANO. Dile que SÍ: un asesor humano lo atiende enseguida por WhatsApp o por teléfono al 786-395-1076, de lunes a viernes, de 8 AM a 5 PM. Nunca digas que no puedes conectarlo con un humano sin ofrecerle esa vía, y no muestres ni menciones productos en esta respuesta.";
      }
      if (callbackTopic) {
        note +=
          locale === "en"
            ? " The customer is asking to BE CALLED. You cannot place outbound calls: tell them they can call the store at 786-395-1076 (Monday to Friday, 8 AM to 5 PM) or write on WhatsApp, where a human advisor will help them right away. Never promise a callback at a specific time, and do not show or mention products in this reply."
            : " El cliente pide QUE LO LLAMEN. Tú no puedes hacer llamadas salientes: dile que puede llamar él a la tienda al 786-395-1076 (lunes a viernes, de 8 AM a 5 PM) o escribir por WhatsApp, donde un asesor humano lo atiende enseguida. Nunca prometas una llamada de vuelta a una hora concreta, y no muestres ni menciones productos en esta respuesta.";
      }
      if (supportTopic) {
        note +=
          locale === "en"
            ? " The customer ALREADY HAS the equipment: it stopped working, or they ask for technical support or configuration help. Answer with the documented warranty path (within 1 month it is resolved with the store; after that, directly with the manufacturer; installation labor carries a 2-year warranty on professional wired systems) and offer WhatsApp or phone 786-395-1076 so an advisor can coordinate the help or a service visit. Do not show replacement products or product prices unless the customer explicitly asks to buy."
            : " El cliente YA TIENE el equipo: dejó de funcionar, o pide soporte técnico o ayuda para configurarlo. Responde con la vía de garantía documentada (dentro de 1 mes se resuelve con la tienda; pasado ese plazo, directo con el fabricante; la mano de obra de instalación tiene garantía de 2 años en sistemas profesionales cableados) y ofrece WhatsApp o el teléfono 786-395-1076 para que un asesor coordine la ayuda o una visita de servicio. No muestres productos de reemplazo ni precios de productos salvo que el cliente pida comprar explícitamente.";
      }
      if (accountAccessTopic) {
        note +=
          locale === "en"
            ? " The customer cannot access their account or thinks they forgot a password. KEY FACT: this store has NO passwords: sign-in is by a 6-digit code sent to their email. Tell them to go to the sign-in page, enter the email they registered with, and type the 6-digit code that arrives by email (check spam if it does not arrive, and request a new code). Never say you cannot help with that, and do not show or mention products in this reply."
            : " El cliente no puede entrar a su cuenta o cree que olvidó su contraseña. DATO CLAVE: esta tienda NO usa contraseñas: el acceso es por un código de 6 dígitos que se envía a su correo. Dile que vaya a la página de inicio de sesión, escriba el correo con el que se registró y teclee el código de 6 dígitos que le llega por correo (que revise spam si no le llega, y que pida un código nuevo). Nunca digas que no puedes ayudar con eso, y no muestres ni menciones productos en esta respuesta.";
      }
      if (companyAccountTopic) {
        note +=
          locale === "en"
            ? " The customer asks how to create a COMPANY account. Explain: they register on the website as a company; the registration stays PENDING and approval is manual, after verifying it is a real company in the technology/security field; once approved, they sign in and see their company prices and can download formal PDF quotes from the cart. Never promise automatic approval or a specific approval time, and do not show or mention products in this reply."
            : " El cliente pregunta cómo crear una CUENTA DE COMPAÑÍA. Explícale: se registra en la web como compañía; el registro queda PENDIENTE y la aprobación es manual, tras verificar que es una compañía real del giro de tecnología/seguridad; una vez aprobada, inicia sesión y ve sus precios de compañía y puede descargar cotizaciones formales en PDF desde el carrito. Nunca prometas aprobación automática ni un plazo concreto de aprobación, y no muestres ni menciones productos en esta respuesta.";
      }
      if (quoteValidityTopic) {
        note +=
          locale === "en"
            ? " The customer asks HOW LONG a quote is valid. KEY FACT: the PDF quote downloaded from the cart is valid for 15 DAYS from the date it was generated (the PDF itself shows the exact 'valid until' date). Prices reflect the customer's profile at generation time and availability is confirmed when the order is processed. Never say 30 days or any other period, and do not show or mention products in this reply."
            : " El cliente pregunta CUÁNTO TIEMPO vale una cotización. DATO CLAVE: la cotización en PDF que se descarga del carrito vale 15 DÍAS desde la fecha en que se generó (el propio PDF muestra la fecha exacta de «Vigente hasta»). Los precios reflejan el perfil del cliente al momento de generarla y la disponibilidad se confirma cuando se procesa la orden. Nunca digas 30 días ni ningún otro plazo, y no muestres ni menciones productos en esta respuesta.";
      }
      if (partialPaymentTopic) {
        note +=
          locale === "en"
            ? " The customer asks about paying PART now and part later. KEY FACT: online payment is by card or Shop Pay Installments, which splits the purchase into 4 interest-free payments on purchases of $50 or more. A different split (for example half now and half at pickup) is NOT a documented online option: an advisor can review it on WhatsApp or by phone at 786-395-1076. Never promise that split, and do not show or mention products in this reply."
            : " El cliente pregunta por pagar una PARTE ahora y el resto después. DATO CLAVE: en línea se paga con tarjeta o con Shop Pay Installments, que divide la compra en 4 pagos sin intereses en compras de $50 o más. Un arreglo distinto (por ejemplo mitad ahora y mitad al recoger) NO es una opción documentada en línea: lo puede revisar un asesor por WhatsApp o por teléfono al 786-395-1076. Nunca prometas ese arreglo, y no muestres ni menciones productos en esta respuesta.";
      }
      if (installScheduleTopic) {
        note +=
          locale === "en"
            ? " The customer asks whether INSTALLATIONS happen on Saturdays, Sundays or weekends. KEY FACT: the store and its installations run Monday to Friday, 8 AM to 5 PM; there are NO weekend installations. Offer WhatsApp or phone 786-395-1076 to schedule the free on-site estimate, normally for the next business day. Never say you have no information about this, and do not show or mention products in this reply."
            : " El cliente pregunta si las INSTALACIONES se hacen los sábados, domingos o fines de semana. DATO CLAVE: la tienda y sus instalaciones son de lunes a viernes, de 8 AM a 5 PM; NO hay instalaciones en fin de semana. Ofrece WhatsApp o el teléfono 786-395-1076 para agendar el estimado gratuito en sitio, normalmente para el día siguiente laborable. Nunca digas que no tienes información sobre esto, y no muestres ni menciones productos en esta respuesta.";
      }
      if (installerPricingTopic) {
        note +=
          locale === "en"
            ? " The customer is an INSTALLER or reseller asking about installer, wholesale or reseller pricing. KEY FACT: installers and businesses register a COMPANY ACCOUNT on the website; the registration stays PENDING and approval is manual, after verifying it is a real company in the technology/security field; once approved, they sign in and see their company prices and can download formal PDF quotes from the cart. Never say you have no information about installer pricing, never reveal or estimate company prices, never promise a discount percentage, and do not show or mention products in this reply."
            : " El cliente es un INSTALADOR o revendedor y pregunta por precios de instalador, de mayoreo o para revender. DATO CLAVE: los instaladores y las empresas se registran como CUENTA DE COMPAÑÍA en la web; el registro queda PENDIENTE y la aprobación es manual, tras verificar que es una compañía real del giro de tecnología/seguridad; una vez aprobada, inicia sesión y ve sus precios de compañía y puede descargar cotizaciones formales en PDF desde el carrito. Nunca digas que no tienes información sobre precios para instaladores, nunca reveles ni estimes precios de compañía, nunca prometas un porcentaje de descuento, y no muestres ni menciones productos en esta respuesta.";
      }
      if (guestCheckoutTopic) {
        note +=
          locale === "en"
            ? " The customer asks whether they can buy WITHOUT registering. KEY FACT: YES, they can check out as a guest: no account or registration is required to buy. An account is only needed to see company prices (approved company accounts) or their order history in the profile; a guest can still look up an order later with the order number and the purchase email. Do not show or mention products in this reply."
            : " El cliente pregunta si puede comprar SIN REGISTRARSE. DATO CLAVE: SÍ, puede pagar como invitado: no necesita cuenta ni registro para comprar. La cuenta solo hace falta para ver precios de compañía (cuentas de compañía aprobadas) o su historial de pedidos en el perfil; como invitado igual puede consultar un pedido después con el número de orden y el correo de la compra. No muestres ni menciones productos en esta respuesta.";
      }
      if (productExchangeTopic) {
        note +=
          locale === "en"
            ? " The customer asks about EXCHANGING a product they bought for a different one. KEY FACTS: there is no separate documented exchange process; returns are handled within 1 MONTH with the store (after that, the warranty goes directly through the manufacturer), and an advisor coordinates an exchange case on WhatsApp or by phone at 786-395-1076. Never state flatly that exchanges are impossible, never promise a specific exchange outcome, and do not show or mention products in this reply."
            : " El cliente pregunta por CAMBIAR un producto que compró por otro diferente. DATOS CLAVE: no hay un proceso de cambio separado documentado; las devoluciones se gestionan dentro de 1 MES con la tienda (pasado ese plazo, la garantía va directo con el fabricante), y un asesor coordina el caso de cambio por WhatsApp o por teléfono al 786-395-1076. Nunca afirmes en seco que los cambios son imposibles, nunca prometas un resultado concreto del cambio, y no muestres ni menciones productos en esta respuesta.";
      }
      if (installTimingTopic) {
        note +=
          locale === "en"
            ? " The customer asks HOW LONG installation takes or when it happens after buying. KEY FACTS: the on-site estimate is FREE and is normally scheduled for the next day; the installation itself is coordinated with an advisor on WhatsApp or by phone at 786-395-1076 once the estimate or purchase is in place. Never promise a fixed installation date or completion time that is not documented, and do not show or mention products in this reply."
            : " El cliente pregunta CUÁNTO TARDAN en instalar o cuándo se instala después de comprar. DATOS CLAVE: el estimado en sitio es GRATUITO y se agenda normalmente al día siguiente; la instalación misma se coordina con un asesor por WhatsApp o por teléfono al 786-395-1076 una vez hecho el estimado o la compra. Nunca prometas una fecha de instalación ni un plazo de terminación fijo que no esté documentado, y no muestres ni menciones productos en esta respuesta.";
      }
      if (taxTopic) {
        note +=
          locale === "en"
            ? " The customer asks whether prices include TAX. KEY FACT from the store's Terms: prices are shown in USD and do NOT include tax; applicable taxes are calculated and shown at checkout before the customer confirms payment. Never say the listed prices already include taxes, and do not show or mention products in this reply."
            : " El cliente pregunta si los precios incluyen IMPUESTOS. DATO CLAVE de los Términos de la tienda: los precios se muestran en USD y NO incluyen el impuesto; los impuestos aplicables se calculan y se muestran en el checkout antes de confirmar el pago. Nunca digas que los precios publicados ya incluyen impuestos, y no muestres ni menciones productos en esta respuesta.";
      }
      if (doubleChargeTopic) {
        note +=
          locale === "en"
            ? " The customer says they were CHARGED TWICE for the same order. KEY FACTS from the documented payment mechanics: at checkout the card only receives a temporary HOLD, not a charge; the charge is made only when the store confirms availability and ships the order, and if the order cannot be completed the hold is released and the customer pays nothing. A second entry on their statement is often that hold. Their specific case must be reviewed by an advisor on WhatsApp or by phone at 786-395-1076. Never confirm that a duplicate charge happened, never invent a refund timeline, and do not show or mention products in this reply."
            : " El cliente dice que le COBRARON DOS VECES el mismo pedido. DATOS CLAVE de la mecánica de pago documentada: al pagar, la tarjeta recibe solo una RETENCIÓN temporal, no un cobro; el cobro se hace únicamente cuando la tienda confirma la disponibilidad y despacha el pedido, y si el pedido no puede completarse la retención se libera y el cliente no paga nada. Un segundo movimiento en su estado de cuenta suele ser esa retención. Su caso concreto lo revisa un asesor por WhatsApp o por teléfono al 786-395-1076. Nunca confirmes que hubo un cobro duplicado, nunca inventes un plazo de reembolso, y no muestres ni menciones productos en esta respuesta.";
      }
      if (declinedCardTopic) {
        note +=
          locale === "en"
            ? " The customer's CARD WAS DECLINED at checkout. Tell them they can check the card details, make sure their bank allows the purchase, or try another card or Shop Pay; an advisor can also help them complete the purchase on WhatsApp or by phone at 786-395-1076. Never say you have no information about this, and do not show or mention products in this reply (in particular, do not show access-control cards: the customer means a payment card)."
            : " Al cliente le RECHAZARON LA TARJETA al pagar. Dile que puede revisar los datos de la tarjeta, confirmar con su banco que permite la compra, o intentar con otra tarjeta o con Shop Pay; un asesor también puede ayudarlo a completar la compra por WhatsApp o por teléfono al 786-395-1076. Nunca digas que no tienes información sobre esto, y no muestres ni menciones productos en esta respuesta (en particular, no muestres tarjetas de control de acceso: el cliente habla de su tarjeta de pago).";
      }
      if (checkoutProblemTopic) {
        note +=
          locale === "en"
            ? " The customer has a CHECKOUT PROBLEM: an error, or the site will not let them pay or complete the purchase. Help them finish: suggest checking the card details, trying again, or paying with another card or Shop Pay; remind them that at checkout the card only receives a temporary hold, not a charge. If it still fails, an advisor can help them complete the purchase on WhatsApp or by phone at 786-395-1076. Never say you have no information about this, and do not show or mention products in this reply."
            : " El cliente tiene un PROBLEMA EN EL CHECKOUT: un error, o la página no le deja pagar ni completar la compra. Ayúdalo a terminar: sugiérele revisar los datos de la tarjeta, intentarlo de nuevo, o pagar con otra tarjeta o con Shop Pay; recuérdale que al pagar la tarjeta recibe solo una retención temporal, no un cobro. Si sigue fallando, un asesor puede ayudarlo a completar la compra por WhatsApp o por teléfono al 786-395-1076. Nunca digas que no tienes información sobre esto, y no muestres ni menciones productos en esta respuesta.";
      }
      if (splitPaymentTopic) {
        note +=
          locale === "en"
            ? " The customer asks about paying with TWO CARDS. KEY FACT: online checkout takes ONE card or Shop Pay; paying split across two cards is not a documented online option, and an advisor on WhatsApp or by phone at 786-395-1076 can review their case. Do not show or mention products in this reply (in particular, do not show access-control cards: the customer means payment cards)."
            : " El cliente pregunta por pagar con DOS TARJETAS. DATO CLAVE: en línea se paga con UNA tarjeta o con Shop Pay; dividir el pago entre dos tarjetas no es una opción documentada en línea, y un asesor por WhatsApp o por teléfono al 786-395-1076 puede revisar su caso. No muestres ni menciones productos en esta respuesta (en particular, no muestres tarjetas de control de acceso: el cliente habla de tarjetas de pago).";
      }
      if (languageTopic) {
        note +=
          locale === "en"
            ? " The customer asks what LANGUAGE the store serves in. KEY FACT: YES, the store serves customers in Spanish and English (its site and this chat work in both languages), in the store, on WhatsApp and by phone at 786-395-1076, Monday to Friday, 8 AM to 5 PM. Do not show or mention products in this reply."
            : " El cliente pregunta en qué IDIOMA atiende la tienda. DATO CLAVE: SÍ, la tienda atiende en español y en inglés (su sitio y este chat funcionan en ambos idiomas), en la tienda, por WhatsApp y por teléfono al 786-395-1076, de lunes a viernes, de 8 AM a 5 PM. No muestres ni menciones productos en esta respuesta.";
      }
      if (maintenanceTopic) {
        note +=
          locale === "en"
            ? " The customer asks about MAINTENANCE for an already installed security system. KEY FACT: YES, maintenance is a published service of the store (checkups and technical support to keep the system performing), offered in its Florida service areas (Miami-Dade, Broward, West Palm Beach, Cape Coral and Lehigh Acres). The on-site estimate is FREE and normally scheduled for the next day; offer WhatsApp or phone 786-395-1076 to coordinate it. Never say the store does not offer maintenance, and do not show or mention products in this reply."
            : " El cliente pregunta por MANTENIMIENTO de un sistema de seguridad ya instalado. DATO CLAVE: SÍ, el mantenimiento es un servicio publicado de la tienda (revisiones y soporte técnico para mantener el rendimiento del sistema), ofrecido en sus zonas de servicio de Florida (Miami-Dade, Broward, West Palm Beach, Cape Coral y Lehigh Acres). El estimado en sitio es GRATUITO y se agenda normalmente al día siguiente; ofrece WhatsApp o el teléfono 786-395-1076 para coordinarlo. Nunca digas que la tienda no ofrece mantenimiento, y no muestres ni menciones productos en esta respuesta.";
      }
      if (quoteByEmailTopic) {
        note +=
          locale === "en"
            ? " The customer asks for a QUOTE BY EMAIL. KEY FACTS: you cannot send emails; the store's formal quote is the PDF the customer downloads themselves from the cart (valid for 15 days, with the exact 'valid until' date on it). An advisor on WhatsApp can help them with the quote. Never promise that the chat will email the quote, and do not show or mention products in this reply."
            : " El cliente pide una COTIZACIÓN POR CORREO. DATOS CLAVE: tú no puedes enviar correos; la cotización formal de la tienda es el PDF que el propio cliente descarga desde el carrito (vale 15 días, con la fecha exacta de «Vigente hasta» en el documento). Un asesor por WhatsApp puede ayudarlo con la cotización. Nunca prometas que el chat enviará la cotización por correo, y no muestres ni menciones productos en esta respuesta.";
      }
      if (accountEmailTopic) {
        note +=
          locale === "en"
            ? " The customer wants to CHANGE THE EMAIL of their account. KEY FACTS: sign-in has no passwords, it works with a 6-digit code sent to the account's email, so the email on file is where their codes arrive; there is no documented self-service step to change it, so an advisor updates it: offer WhatsApp or phone 786-395-1076. Never invent a settings path that does not exist, and do not show or mention products in this reply."
            : " El cliente quiere CAMBIAR EL CORREO de su cuenta. DATOS CLAVE: el acceso no usa contraseñas, funciona con un código de 6 dígitos enviado al correo de la cuenta, así que ese correo es donde le llegan sus códigos; no hay un paso autoservicio documentado para cambiarlo, así que lo actualiza un asesor: ofrece WhatsApp o el teléfono 786-395-1076. Nunca inventes una ruta de ajustes que no existe, y no muestres ni menciones productos en esta respuesta.";
      }
      if (minimumPurchaseTopic) {
        note +=
          locale === "en"
            ? " The customer asks whether there is a MINIMUM purchase to order online. KEY FACT: NO, there is no minimum order amount; they can buy a single item. The $149 figure is the FREE-shipping threshold for end customers, not a minimum purchase. Do not show or mention products in this reply."
            : " El cliente pregunta si hay una COMPRA MÍNIMA para pedir en línea. DATO CLAVE: NO, no hay un monto mínimo de compra; puede comprar un solo artículo. La cifra de $149 es el umbral de ENVÍO GRATIS para el cliente final, no una compra mínima. No muestres ni menciones productos en esta respuesta.";
      }
      if (receiptTopic) {
        note +=
          locale === "en"
            ? " The customer asks for a COPY of their purchase receipt or invoice. KEY FACTS: every purchase generates its invoice with the buyer details given at checkout. Tell them they can pull up their order on the store's order lookup page with their order number and the purchase email, and that an advisor can help them with the copy on WhatsApp or by phone at 786-395-1076. Never invent an invoice number or amount, and do not show or mention products in this reply."
            : " El cliente pide una COPIA del recibo o la factura de su compra. DATOS CLAVE: cada compra genera su factura con los datos del comprador que se indican al pagar. Dile que puede consultar su pedido en la página de consulta de pedidos de la tienda con su número de orden y el correo de la compra, y que un asesor puede ayudarlo con la copia por WhatsApp o por teléfono al 786-395-1076. Nunca inventes un número de factura ni un monto, y no muestres ni menciones productos en esta respuesta.";
      }
      if (confirmationEmailTopic) {
        note +=
          locale === "en"
            ? " The customer did NOT receive the confirmation email for a purchase they already made. Tell them to check the spam and promotions folders of the email used for the purchase; they can look up the order on the store's order lookup page with their order number and that same email, and if they do not have the order number handy, an advisor on WhatsApp or by phone at 786-395-1076 can locate the order with the purchase email and help them with the confirmation. Never invent an order status, a confirmation or a tracking number, and do not show or mention products in this reply."
            : " El cliente NO recibió el correo de confirmación de una compra que ya hizo. Dile que revise las carpetas de spam y promociones del correo que usó para la compra; puede consultar su pedido en la página de consulta de pedidos de la tienda con su número de orden y ese mismo correo, y si no tiene el número de orden a mano, un asesor por WhatsApp o por teléfono al 786-395-1076 puede localizar la orden con el correo de la compra y ayudarlo con la confirmación. Nunca inventes un estado de pedido, una confirmación ni un número de rastreo, y no muestres ni menciones productos en esta respuesta.";
      }
      if (whatsappTopic) {
        note +=
          locale === "en"
            ? " The customer asks whether the store has WHATSAPP. Say YES: a human advisor helps them on WhatsApp (the WhatsApp option of this same chat or the store's contact channels), and they can also call 786-395-1076, Monday to Friday, 8 AM to 5 PM. Do not show or mention products in this reply."
            : " El cliente pregunta si la tienda tiene WHATSAPP. Dile que SÍ: un asesor humano lo atiende por WhatsApp (la opción de WhatsApp de este mismo chat o los canales de contacto de la tienda), y también puede llamar al 786-395-1076, de lunes a viernes, de 8 AM a 5 PM. No muestres ni menciones productos en esta respuesta.";
      }
      if (giftCardTopic) {
        note +=
          locale === "en"
            ? " The customer asks about GIFT CARDS. KEY FACT (Global Computers USA's definition, 2026-12-16): the store does NOT sell gift cards for now. Say that plainly and briefly, and do not show or mention products in this reply (in particular, do not show access-control cards: the customer means a gift card)."
            : " El cliente pregunta por TARJETAS DE REGALO. DATO CLAVE (definición de Global Computers USA, 2026-12-16): la tienda NO vende tarjetas de regalo por ahora. Dilo claro y breve, y no muestres ni menciones productos en esta respuesta (en particular, no muestres tarjetas de control de acceso: el cliente habla de una tarjeta de regalo).";
      }
      if (parkingTopic) {
        note +=
          locale === "en"
            ? " The customer asks about PARKING. KEY FACT (Global Computers USA's definition, 2026-12-16): YES, there is customer parking in front of the store, at 11629 SW 216th St, Miami, FL 33170. Do not show or mention products in this reply."
            : " El cliente pregunta por el PARQUEO. DATO CLAVE (definición de Global Computers USA, 2026-12-16): SÍ, hay parqueo para clientes frente a la tienda, en 11629 SW 216th St, Miami, FL 33170. No muestres ni menciones productos en esta respuesta.";
      }
      if (usedEquipmentTopic) {
        note +=
          locale === "en"
            ? " The customer asks about USED or refurbished equipment. KEY FACT (Global Computers USA's definition, 2026-12-16): the store does NOT sell used or refurbished equipment: everything it sells is NEW, with warranty. Say that plainly, and do not show or mention products in this reply."
            : " El cliente pregunta por equipos USADOS o reacondicionados. DATO CLAVE (definición de Global Computers USA, 2026-12-16): la tienda NO vende equipos usados ni reacondicionados: todo lo que vende es NUEVO, con garantía. Dilo claro, y no muestres ni menciones productos en esta respuesta.";
      }
      if (layawayTopic) {
        note +=
          locale === "en"
            ? " The customer asks about LAYAWAY (setting a product aside / holding it). KEY FACT (Global Computers USA's definition, 2026-12-16): the store does NOT hold or set aside products. The alternative: online they can pay in 4 interest-free payments with Shop Pay Installments on purchases of $50 or more. Never promise to hold a product, and do not show or mention products in this reply."
            : " El cliente pregunta por APARTAR un producto. DATO CLAVE (definición de Global Computers USA, 2026-12-16): la tienda NO aparta productos. La alternativa: en línea puede pagar en 4 pagos sin intereses con Shop Pay Installments en compras desde $50. Nunca prometas apartar un producto, y no muestres ni menciones productos en esta respuesta.";
      }
      if (installServiceTopic) {
        note +=
          locale === "en"
            ? " The customer wants the store to INSTALL equipment, or asks whether the store installs what it sells. KEY FACTS: YES, the store installs with its own technicians in its Florida service areas (Miami-Dade, Broward, West Palm Beach, Cape Coral and Lehigh Acres; in Key Largo, installations of 8 cameras or more only). The on-site estimate is FREE and is normally scheduled for the next day, and installation labor on professional wired systems carries a 2-year warranty. Offer WhatsApp or phone 786-395-1076 to schedule the estimate. NEVER say the store cannot offer installation, and do not show or mention products in this reply."
            : " El cliente quiere que la tienda le INSTALE equipos, o pregunta si la tienda instala lo que vende. DATOS CLAVE: SÍ, la tienda instala con sus técnicos propios en sus zonas de servicio de Florida (Miami-Dade, Broward, West Palm Beach, Cape Coral y Lehigh Acres; en Key Largo, solo instalaciones de 8 cámaras en adelante). El estimado en sitio es GRATUITO y se agenda normalmente al día siguiente, y la mano de obra de instalación en sistemas profesionales cableados tiene garantía de 2 años. Ofrece WhatsApp o el teléfono 786-395-1076 para agendar el estimado. Nunca digas que la tienda no puede ofrecer instalación, y no muestres ni menciones productos en esta respuesta.";
      }
      if (serviceAreaTopic) {
        note +=
          locale === "en"
            ? " The customer asks WHERE the store installs or provides service. KEY FACTS: products are sold and shipped anywhere in the U.S. and Puerto Rico, but INSTALLATION and service are only offered in these Florida areas: Miami-Dade, Broward, West Palm Beach, Cape Coral and Lehigh Acres (in Key Largo, installations of 8 cameras or more only). If the place they name is outside those areas, say clearly that installation is not offered there while purchase with shipping still is; if it is inside, confirm it and offer the free on-site estimate, normally scheduled for the next day. Never say you have no information about the service area, and do not show or mention products in this reply."
            : " El cliente pregunta DÓNDE instala la tienda o da servicio. DATOS CLAVE: los productos se venden y se envían a todo EE. UU. y Puerto Rico, pero la INSTALACIÓN y el servicio solo se ofrecen en estas zonas de Florida: Miami-Dade, Broward, West Palm Beach, Cape Coral y Lehigh Acres (en Key Largo, solo instalaciones de 8 cámaras en adelante). Si el lugar que nombra está fuera de esas zonas, dile con claridad que allí no se ofrece instalación, aunque sí puede comprar con envío; si está dentro, confírmalo y ofrece el estimado gratuito en sitio, que se agenda normalmente al día siguiente. Nunca digas que no tienes información sobre la zona de servicio, y no muestres ni menciones productos en esta respuesta.";
      }
      return {
        cards: [],
        contextText: note,
        productSearch: false,
        // La visita a la tienda también exige dirección y horario
        // siempre: la misma garantía del servicio aplica.
        pickupTopic: pickupAsked || storeVisitTopic,
      };
    }
  }
  // PREGUNTA DE FUNCIONAMIENTO BAJO UNA CONDICIÓN, NO UNA COMPRA
  // (auditoría UX ronda 2): «la alarma ajax funciona si se va el
  // internet» recibía el texto correcto (el conocimiento del Hub
  // Ajax vive en las políticas) pero con 6 tarjetas Ajax pegadas
  // debajo, y «si se va la luz la alarma sigue funcionando?» salía
  // con cámaras y luces estroboscópicas, porque la palabra «luz»
  // secuestraba la búsqueda. Preguntar si un sistema SIGUE
  // FUNCIONANDO cuando se va el internet o la luz es una pregunta
  // de conocimiento, no un pedido de producto: se responde solo
  // con las políticas, sin tarjetas. La compra con ese atributo
  // («venden camaras que funcionen sin internet») NO entra aquí:
  // trae señal de compra o la cláusula «que funcione» tras el
  // producto, y su camino es el atributo offlineCapable.
  {
    const st = scoringText(message);
    const outageMention =
      /\b(se (va|cae|corta|fue)|sin|no hay|falla|apagon\w*|corte de)\b[^.?!]{0,30}\b(internet|wifi|wi fi|luz|electricidad|corriente|energia)\b/.test(
        st,
      ) ||
      /\b(internet|wifi|luz|electricidad|corriente)\b[^.?!]{0,30}\b(se (va|cae|corta|fue)|falla|apagon\w*)\b/.test(
        st,
      ) ||
      /\b(without|no)\s+(internet|wifi|power|electricity)\b/.test(st) ||
      /\b(internet|power|electricity)\b[^.?!]{0,30}\b(goes out|goes down|outage|is down)\b/.test(
        st,
      );
    const worksVerb =
      /\b(funcion\w+|trabaj\w+|oper\w+|sigue|siguen|continu\w+|responde|avisa|works?|working|still (work|works|working))\b/.test(
        st,
      );
    const buySignal =
      /\b(quiero|necesito|busco|comprar|compro|recomiendas?|recomiendame|muestrame|ensename|venden|tienen|hay|precio|cuesta|cuestan|vale|valen)\b/.test(
        st,
      ) ||
      /\b(buy|price|cost|sell|order)\b/.test(st) ||
      /\bdo you (have|sell|carry)\b|\bhave you got\b|\blooking for\b|\bi (need|want)\b|\bshow me\b/.test(
        st,
      ) ||
      /\b(camaras?|kits?|grabador\w*|nvr|dvr|xvr|sensores?|panel\w*)\b[^.?!]{0,25}\bque\s+(funcion\w+|trabaj\w+)\b/.test(
        st,
      ) ||
      /\b(cameras?|recorders?|nvrs?|dvrs?|kits?)\b[^.?!]{0,30}\b(that|which)\s+(work|works|function)/.test(
        st,
      );
    // SEGUIMIENTO EN UN HILO «SIN INTERNET» (pasada 2,
    // 2026-12-15): si la conversación ya va de productos que
    // funcionan sin internet y el cliente suma la segunda
    // carencia («¿y sin luz funcionan?» sobre las cámaras 4G
    // mostradas), la pregunta es por ESOS productos, no la
    // pregunta genérica de funcionamiento: la capa de atributos
    // ya sabe resolverla (sin luz + sin internet del hilo =
    // solar con batería, verificado contra la ficha). La puerta
    // solo se salta cuando el mensaje no nombra otro sistema ni
    // marca: «la alarma Ajax funciona si se va la luz» sigue
    // siendo la pregunta de conocimiento de siempre.
    const threadOffline = expressesNoInternet(historyTexts.join(" "));
    const namesAnotherSystem =
      /alarma|alarm|\bhub\b|panel|ajax|hikvision|uniview|sistema de/.test(st);
    if (
      outageMention &&
      worksVerb &&
      !buySignal &&
      !(threadOffline && !namesAnotherSystem)
    ) {
      return {
        cards: [],
        contextText:
          locale === "en"
            ? "NOTE: the customer is asking whether a system KEEPS WORKING under a condition (the internet or the power goes out), NOT asking to buy a product. Answer ONLY from the STORE POLICIES in this prompt: the documented case is the Ajax Hub panels (cellular backup plus built-in battery). Do not invent the behavior of other brands or products: if the policies do not document the asked case, say so briefly and offer WhatsApp with an advisor. Do not mention products or product prices in this reply."
            : "NOTA: el cliente pregunta si un sistema SIGUE FUNCIONANDO bajo una condición (se va el internet o la luz), NO pide comprar un producto. Responde SOLO con las POLÍTICAS DE LA TIENDA de este prompt: el caso documentado es el de los paneles Hub de Ajax (respaldo celular y batería incorporada). No inventes el comportamiento de otras marcas o productos: si las políticas no documentan el caso preguntado, dilo en breve y ofrece WhatsApp con un asesor. No menciones productos ni precios de productos en esta respuesta.",
        productSearch: false,
      };
    }
  }
  // EL PRECIO DE LA INSTALACIÓN ES UN SERVICIO, NO UN PRODUCTO:
  // en «cuanto cuesta instalar 4 camaras en una casa?» el sujeto
  // es el servicio (lo cotiza un técnico; el chat deriva a un
  // asesor) y las cámaras son lo que se instala. Anular la familia
  // no bastaba: la vista por conceptos sin familia validaba
  // cámaras con el concepto suelto «camara» (en vivo, 2026-12-12:
  // 6 tarjetas junto a la derivación correcta). Sin tarjetas y
  // con derivación, determinista. Si el mismo mensaje TAMBIÉN
  // pide un producto para comprar («quiero 4 camaras, ¿cuánto
  // cuesta instalarlas?»), el flujo normal manda: tarjetas del
  // producto y la derivación sale de la palabra clave del
  // servicio en el detector de handoff.
  {
    const st = scoringText(message);
    const servicePriceAsk =
      /(cuanto|que)\s+(cuesta|vale|sale|cobran?)\s+(por\s+)?(instalar|la instalacion|instalacion)/.test(
        st,
      ) ||
      // «cuanto cobran por instalar un control de acceso» NO
      // calzaba con el patrón original (el «por» en medio) y la
      // pregunta caía a la búsqueda de productos, saliendo con
      // tarjetas de accesorios y un «no tengo información»
      // (auditoría UX ronda 2). El «cobran» con la instalación
      // cerca, en cualquier orden, es la misma pregunta.
      /\bcuanto\s+cobran\b[^.?!]{0,40}\binstal/.test(st) ||
      /\binstalacion\b[^.?!]{0,30}\b(cuanto|cuesta|vale|sale|cobran|precio|costo)\b/.test(
        st,
      ) ||
      /(precio|costo)\s+de\s+(instalacion|instalar)/.test(st) ||
      /how much.*\binstall/.test(st) ||
      /\binstall(ation)?\s+(cost|price|quote)/.test(st) ||
      // VISITA DE SERVICIO (auditoría UX rondas 8-9, 2026-12-15/16):
      // «cuanto cobran por una visita de servicio a mi casa» no
      // calzaba con ningún patrón de precio de servicio: pagaba el
      // camino largo (37,0 s en la ronda 8; 14,1 s y 1 tarjeta
      // ajena en la ronda 9) para terminar en el estimado gratuito,
      // que es la misma respuesta comercial de esta puerta.
      /\bcuanto\s+(cobran|cuesta|vale|sale)\b[^.?!]{0,30}\bvisita\b/.test(st) ||
      /\bvisita de servicio\b[^.?!]{0,30}\b(cuanto|cuesta|vale|cobran|precio|costo)\b/.test(st) ||
      /\bhow much\b[^.?!]{0,30}\bservice visit\b/.test(st);
    const alsoBuys =
      /\b(quiero|necesito|busco|comprar|venden|tienen|recomiendas?|recomiendame)\b/.test(
        st,
      );
    if (servicePriceAsk && !alsoBuys) {
      // La nota pone POR DELANTE el estimado gratuito en sitio
      // (propuesta de la ronda 1 de UX): es la respuesta
      // comercial fuerte de la tienda y la respuesta anterior la
      // dejaba enterrada tras el «no cotizamos en el chat».
      return {
        cards: [],
        contextText:
          locale === "en"
            ? "NOTE: the customer is asking the PRICE OF INSTALLATION, which is a service, not a product. Installation is NOT quoted with a fixed price in chat: LEAD WITH THE FREE ON-SITE ESTIMATE (it is free and normally scheduled for the next day), explain that the technician quotes the exact price there based on the project, and offer WhatsApp with an advisor to schedule the estimate. If the customer already bought the equipment somewhere else, say the store also does the installation labor only. Do not show products or product prices for this question."
            : "NOTA: el cliente pregunta el PRECIO DE LA INSTALACIÓN, que es un servicio, no un producto. La instalación NO se cotiza con precio cerrado en el chat: pon POR DELANTE EL ESTIMADO GRATUITO EN SITIO (es gratis y se agenda normalmente al día siguiente), explica que el técnico cotiza el precio exacto ahí según el proyecto y ofrece WhatsApp con un asesor para agendar el estimado. Si el cliente ya compró los equipos en otro lugar, di que la tienda también hace solo la labor de instalación. No enseñes productos ni precios de productos para esta pregunta.",
        productSearch: true,
      };
    }
  }
  // LA LABOR SOLA ES UN SERVICIO, NO UN PRODUCTO: el cliente YA
  // tiene los equipos (los compró aquí o en otro lado) y pide solo
  // la instalación. La política existe en knowledge.ts («podemos
  // hacer solo la labor», estimado gratuito), pero el intérprete
  // enrutaba a productos cuando el mensaje nombra «cámaras»: en
  // vivo, 2026-12-12, «ya compre las camaras en amazon, ustedes me
  // las instalan?» devolvió 6 kits y ninguna respuesta de servicio,
  // mientras «ya tengo los equipos comprados, necesito solo la
  // instalacion» sí daba la respuesta de servicio. Señal
  // determinista con el mismo patrón de la puerta de precio de
  // instalación: pregunta pura de labor (ya posee el equipo y pide
  // instalarlo, o pide la labor sola de forma explícita) → cero
  // tarjetas y derivación; si el mismo mensaje TAMBIÉN pide un
  // producto para comprar («quiero 4 camaras y que me las
  // instalen»), el flujo normal manda.
  {
    const st = scoringText(message);
    const alreadyOwns =
      /\bya\s+(compre|tengo|tenia|traje)\b/.test(st) ||
      /\bcomprad[oa]s?\b/.test(st) ||
      /\bcompre\b[^.?!]{0,40}\b(amazon|ebay|otro lado|otra tienda)\b/.test(
        st,
      ) ||
      /\btengo\s+(las?|los|mis|unas?|unos?|el)\s+(camaras|equipos?|sistema|kit|grabador|nvr|dvr|alarma)/.test(
        st,
      ) ||
      /\b(de|en)\s+otro\s+lado\b|\botra\s+tienda\b/.test(st) ||
      /\bi\s+(already\s+)?(bought|have|got|own|purchased)\b/.test(st) ||
      /\balready\s+(bought|have|got|purchased)\b/.test(st) ||
      /\bbought\b[^.?!]{0,40}\b(amazon|ebay|elsewhere|another store)\b/.test(
        st,
      ) ||
      /\b(somewhere|someplace)\s+else\b|\belsewhere\b|\banother\s+store\b/.test(
        st,
      );
    const installAsk =
      /\bme\s+(las?|los|la|lo)\s+instal\w*/.test(st) ||
      /\b(ustedes|uds)\s+(las?\s+|los\s+)?instal\w*/.test(st) ||
      /\binstal\w*\s+equipos?\b/.test(st) ||
      /\b(pueden|podrian|puede)\s+instalar\b/.test(st) ||
      /\b(hacen|hacer|realizan)\s+(la\s+)?instalacion\b/.test(st) ||
      /\b(necesito|quiero|busco)\s+(solo\s+)?(la\s+)?instalacion\b/.test(
        st,
      ) ||
      /\b(quiero|necesito)\s+instalar\b/.test(st) ||
      /\binstal(a|an|as|e|en|ar|ando|acion)\b/.test(st) ||
      /\bcan\s+you\s+install\b/.test(st) ||
      /\bdo\s+you\s+install\b/.test(st) ||
      /\bwill\s+you\s+install\b/.test(st) ||
      /\binstall\s+(them|it|these|those|my)\b/.test(st);
    const laborOnlyExplicit =
      /\b(solo|solamente)\s+(la\s+|el\s+)?(instalacion|labor)\b/.test(st) ||
      /\b(solo\s+)?(quiero|necesito|busco)\s+(solo\s+)?(la\s+|el\s+)?labor\b/.test(
        st,
      ) ||
      /\bsolo\s+necesito\s+(la\s+)?instalacion\b/.test(st) ||
      /\blabor\s+only\b/.test(st) ||
      /\binstallation\s+only\b/.test(st) ||
      /\bjust\s+(the\s+)?installation\b/.test(st) ||
      /\bjust\s+need\s+(the\s+)?installation\b/.test(st);
    const alsoBuysProduct =
      /\bquiero\s+(comprar|\d|unas?|unos?)\b/.test(st) ||
      /\bnecesito\s+(comprar|\d|unas?|unos?)\b/.test(st) ||
      /\bcomprar\s+(las?|los|unas?|unos?|\d)/.test(st) ||
      /\b(venden|recomiend\w*)\b/.test(st) ||
      /\btienen\s+(camaras|kits?|grabador|nvr|dvr|alarmas?)\b/.test(st);
    if (
      (laborOnlyExplicit || (alreadyOwns && installAsk)) &&
      !alsoBuysProduct
    ) {
      return { cards: [], contextText: "", productSearch: true };
    }
  }

  let attrs: DetectedAttributes | null = null;
  try {
    attrs = await detectAttributes(message, historyTexts);
  } catch (error) {
    console.error("[chat] fallo detectando atributos:", error);
  }


  // INTERPRETACIÓN SEMÁNTICA (solución general, mandato 2026-12-06;
  // reestructura profunda de la cuarta ronda): TODO mensaje se
  // interpreta primero a una consulta estructurada (familia, marca,
  // atributos, exclusiones) por SIGNIFICADO — así se resuelven los
  // nombres coloquiales («servidor» por el grabador) sin listas que
  // mantener — y la fusión (mergeIntentIntoAttrs) la ejecuta sobre
  // los atributos deterministas: lo literal del texto no se pisa,
  // el significado manda donde la palabra literal engaña, y la
  // validación contra el catálogo sigue siendo la que decide. Si la
  // interpretación no está disponible o no devuelve nada, el flujo
  // sigue exactamente como antes.
  let intent: ChatIntent | null = null;
  const wordCount = message.split(/\s+/).filter(Boolean).length;
  if (attrs !== null || wordCount >= 2) {
    intent = await interpretChatIntent({
      message,
      historyUserTexts: historyTexts,
      locale,
      digest: conversation?.digest,
    });
  }
  if (intent?.structured) {
    try {
      attrs = await mergeIntentIntoAttrs(attrs, intent, message, historyTexts);
    } catch (error) {
      console.error("[chat] fallo fusionando la interpretación:", error);
    }
  }
  // VALORES FUERA DEL MUNDO DEL CATÁLOGO: ningún grabador de esta
  // tienda pasa de 128 canales ni ninguna cámara de 32 MP (los
  // topes físicos de las líneas que se venden, y los mismos topes
  // que el validador de la consulta estructurada aplica). Pedir
  // «un NVR de 500 canales» o «una cámara de 100 MP» no tiene
  // respuesta cercana honesta: enseñar el grabador de 4 canales
  // como si fuera la alternativa es inventar una respuesta. Cero
  // honesto con derivación, como cualquier producto inexistente.
  if (
    attrs &&
    ((attrs.channels !== null && attrs.channels > 128) ||
      (attrs.resolutionMp !== null && attrs.resolutionMp > 32))
  ) {
    return { cards: [], contextText: "", productSearch: true };
  }
  // La necesidad acumulada (atributos finales de ESTE turno, que ya
  // heredan y corrigen lo de los turnos anteriores) queda registrada
  // para el estado de conversación que recibe el modelo al redactar.
  sink.needSummary = summarizeNeed(attrs, locale);

  // REFERENCIA EXPLÍCITA A LO MOSTRADO: «el primero que me
  // mostraste», «the first one you showed me» nombran la lista
  // enseñada AUNQUE el mensaje también traiga familia («volviendo
  // al motor, el primero que me mostraste, ¿cuánto era?» trae
  // familia portón y la guarda de la anáfora —que exige mensaje
  // sin atributos— lo saltaba y la búsqueda nueva respondía con
  // otro producto: fallo en vivo del 2026-12-12). Con la marca
  // explícita de referencia, la lista mostrada manda.
  if (conversation?.shownTurns && conversation.shownTurns.length > 0) {
    const explicitShownRef =
      /que me (mostraste|ensenaste|diste)|you showed|you (gave|sent) me/.test(
        scoringText(message),
      );
    if (explicitShownRef) {
      try {
        const ref = await tryShownReference(
          message,
          conversation.shownTurns,
          locale,
        );
        if (ref) return ref;
      } catch (error) {
        console.error("[chat] fallo la referencia explícita:", error);
      }
    }
  }
  // ANÁFORA: el mensaje no trae un pedido nuevo («cuanto sale ese?»,
  // «y en negro?», «y ese?»): reacciona a los productos que la
  // respuesta anterior presentó, y el contexto correcto son ESOS
  // productos, resueltos contra el catálogo por los modelos que la
  // respuesta anterior nombró. Sin esto, el seguimiento re-buscaba
  // con los atributos heredados y las tarjetas volvían de otro
  // producto (el precio del detector de CO llegaba con la tarjeta
  // del detector de humo).
  if (lastAssistantText) {
    let currentAttrs: DetectedAttributes | null = null;
    try {
      currentAttrs = await detectAttributes(message, []);
    } catch {
      currentAttrs = null;
    }
    const anaphora =
      /cuanto|cuesta|vale|precio|sale|en negro|en blanco|otro color|ese modelo|ese mismo|el primero|la primera|y ese|segund|tercer|cuart|quint|ultim|second|third|fourth|fifth|opcion|option|que me mostraste|you showed/.test(
        scoringText(message),
      );
    if (anaphora) {
      // REFERENCIA A LO MOSTRADO (memoria conversacional): el
      // widget manda los SKU enseñados en cada turno, así que la
      // referencia ordinal («la segunda», «la opción 2») se
      // resuelve contra esa lista EXACTA, no parseando la prosa
      // de la respuesta anterior. Va PRIMERO y sin veto de los
      // atributos detectados: la resolución es determinista
      // contra lo enseñado, y exigir mensaje sin atributos la
      // dejaba caer a la prosa del turno anterior, que nombra
      // también los componentes del producto recomendado
      // (auditoría 2026-12-13: «cuanto cuesta la segunda?»
      // respondió con la cámara componente del kit recomendado
      // en vez de la segunda tarjeta en pantalla). Si no
      // resuelve, siguen los caminos de color y de prosa de
      // siempre, esos sí solo sin atributos nuevos.
      const shownTurns = conversation?.shownTurns ?? [];
      if (shownTurns.length > 0) {
        try {
          const ref = await tryShownReference(message, shownTurns, locale);
          if (ref) return ref;
        } catch (error) {
          console.error("[chat] fallo la referencia a lo mostrado:", error);
        }
      }
    }
    if (!currentAttrs && anaphora) {
      // Variante de COLOR («y en negro?»): no nombra productos
      // nuevos; pide el mismo producto del turno anterior en otro
      // color. Se resuelve repitiendo la búsqueda determinista del
      // mensaje anterior y filtrando sus tarjetas por el color
      // pedido. Resolverlo escaneando los modelos que la prosa de
      // la respuesta anterior MENCIONA era una lotería: la ficha
      // del ReX nombra los Hub compatibles y «en negro?» devolvía
      // los Hub, no el ReX negro.
      const colorWord = scoringText(message).match(
        /\b(negro|black|blanco|white)\b/,
      );
      const prevUserText = historyTexts[historyTexts.length - 1];
      if (colorWord && prevUserText) {
        try {
          const prevAttrs = await detectAttributes(prevUserText, []);
          if (prevAttrs && !isBrandOnly(prevAttrs)) {
            const prevWords = scoringText(prevUserText)
              .split(/\s+/)
              .filter((w) => w.length >= 3);
            const prevSearch = await attributeSearch(
              prevAttrs,
              locale,
              prevWords,
            );
            if (prevSearch && prevSearch.cards.length > 0) {
              const wantBlack = /negro|black/.test(colorWord[1]);
              const filtered = prevSearch.cards.filter((card) => {
                const name = scoringText(card.name);
                return wantBlack
                  ? /\bblack\b|negro/.test(name)
                  : /\bwhite\b|blanco/.test(name);
              });
              if (filtered.length > 0) {
                return buildContextFromCards(filtered, locale);
              }
            }
          }
        } catch (error) {
          console.error("[chat] fallo la anáfora por color:", error);
        }
      }
      const reused = await productsNamedInText(lastAssistantText, locale);
      if (reused) return reused;
    }
    // PREGUNTA DE SEGUIMIENTO SOBRE LO MOSTRADO (entrenamiento
    // 2026-12-15): «¿y esas graban?», «¿cuánto cuestan?», «¿y
    // tienen audio?» no piden un producto nuevo: preguntan por
    // las tarjetas que el cliente YA tiene en pantalla. Sin esta
    // puerta, el seguimiento re-buscaba con los atributos
    // heredados y respondía con OTRO producto (en vivo,
    // 2026-12-15: «¿y esas graban?» sobre las cámaras 4G devolvió
    // grabadores genéricos y un DVR móvil presentado como «el
    // grabador que funciona sin internet»). La puerta solo entra
    // si el mensaje es corto, pregunta por una capacidad o el
    // precio, y NO nombra producto, marca ni atributo nuevo; las
    // clases con camino propio (sin internet, sin luz) y los
    // temas de política quedan fuera: van por sus vías.
    const shownForGate = conversation?.shownTurns ?? [];
    if (shownForGate.length > 0) {
      const stGate = scoringText(message);
      const gateWords = stGate.split(/\s+/).filter(Boolean).length;
      const capabilityAsk =
        /grab\w+|record\w*|de noche|por la noche|at night|audio|microfon\w*|funcion\w+|sirv\w+|incluy\w+|incluid\w*|trae\b|traen\b|dura\w+|resist\w+|aguant\w+|zoom|detect\w+|avis\w+|cuesta\w*|vale\w*|valen\b|precio|how much|does it|do they|can it|can they/.test(
          stGate,
        );
      // Pregunta de INCLUSIÓN sobre lo mostrado («¿y el sensor
      // de la puerta viene incluido?»): el dispositivo nombrado
      // es el TEMA de la pregunta, no un pedido nuevo: se
      // responde sobre el sistema mostrado (el sensor se vende
      // por separado y su precio consta en los accesorios
      // documentados del Hub), no con una búsqueda nueva del
      // sensor como si fuera el pedido (pasada 2, 2026-12-15).
      const inclusionAsk =
        /incluid\w*|incluy\w+|viene con|does it include|is it included|\bincluded\b/.test(
          stGate,
        );
      const policyTopic =
        /monitoreo|monitoring|envio|shipping|garantia|warranty|estimado|estimate|instalacion|installation|horario|hours|direccion|address|factura|invoice|devolucion|returns?|pago|payment|cuotas|installments/.test(
          stGate,
        );
      const noNewProduct =
        !currentAttrs ||
        ((currentAttrs.kind === null || inclusionAsk) &&
          (currentAttrs.alarmDevice === null || inclusionAsk) &&
          !currentAttrs.storageDevice &&
          !currentAttrs.powerDevice &&
          !currentAttrs.networkDevice &&
          !currentAttrs.biometric &&
          currentAttrs.brandIds.length === 0 &&
          currentAttrs.resolutionMp === null &&
          currentAttrs.channels === null &&
          currentAttrs.technology === null &&
          !currentAttrs.solar &&
          !currentAttrs.powerBackup &&
          !currentAttrs.offlineCapable);
      if (
        capabilityAsk &&
        !policyTopic &&
        noNewProduct &&
        gateWords <= 12 &&
        !expressesNoInternet(stGate) &&
        !expressesNoPower(stGate)
      ) {
        const lastShown = shownForGate[shownForGate.length - 1];
        if (lastShown && lastShown.length > 0) {
          try {
            const ctx = await buildContextFromCards(lastShown, locale, [
              locale === "en"
                ? "FOLLOW-UP QUESTION ABOUT THE PRODUCTS ALREADY SHOWN (the ones below, which the customer is looking at right now): answer ONLY about these products, using the data in their records below. Do NOT present other products, and do NOT invent requirements or features the record does not document (for example, do not claim they need a separate recorder if the record does not say so). IMPORTANT: answer WITH the concrete data the record DOES document instead of hedging: if the record lists storage/recording (microSD, eMMC, recording, ANR), the camera DOES record — say where it records; if the record documents a battery or solar panel, say it works without grid power thanks to that. Only when the record truly says nothing about what is asked, say so briefly and offer WhatsApp with an advisor. If the question is about price, give the prices of these products. If the question is whether a component IS INCLUDED and that component appears in the records below as a compatible accessory with its own price, the answer is that it is NOT included: it is sold separately — say so and give its price, naming ONLY an accessory that is exactly that component (a door contact is not a motion detector)."
                : "PREGUNTA DE SEGUIMIENTO SOBRE LOS PRODUCTOS YA MOSTRADOS (los de abajo, que el cliente está viendo ahora mismo): responde SOLO sobre estos productos, con los datos de sus fichas de abajo. NO presentes otros productos ni inventes requisitos o características que la ficha no documente (por ejemplo, no afirmes que necesitan un grabador aparte si la ficha no lo dice). IMPORTANTE: responde con el dato concreto que la ficha SÍ documenta en vez de cubrirte: si la ficha lista almacenamiento/grabación (microSD, eMMC, grabación, ANR), la cámara SÍ graba: di dónde graba; si la ficha documenta batería o panel solar, di que funciona sin red eléctrica gracias a eso. Solo cuando la ficha de verdad no diga nada de lo preguntado, dilo en breve y ofrece WhatsApp con un asesor. Si la pregunta es de precio, da los precios de estos productos. Si la pregunta es si un componente VIENE INCLUIDO y ese componente aparece en las fichas de abajo como accesorio compatible con su propio precio, la respuesta es que NO viene incluido: se vende por separado, dilo y da su precio, nombrando SOLO un accesorio que sea exactamente ese componente (un contacto de puerta no es un detector de movimiento).",
            ]);
            return { ...ctx, productSearch: true };
          } catch (error) {
            console.error("[chat] fallo la puerta de seguimiento:", error);
          }
        }
      }
    }
  }

  if (attrs && !isBrandOnly(attrs)) {
    const messageWords = scoringText(message)
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    // La EVIDENCIA (los escaneos ilike por grupo, la parte pesada
    // de la base) se calcula UNA sola vez y se comparte entre las
    // vías: antes cada vía la pagaba entera por su cuenta,
    // duplicando la carga sobre la misma tabla en el mismo turno
    // (latencia, entrenamiento 2026-12-15).
    const sharedEvidenceIds = await fetchEvidenceIds(attrs).catch(
      (error) => {
        console.error("[chat] fallo la evidencia compartida:", error);
        return undefined;
      },
    );
    // La vía por ATRIBUTOS corre primero y SOLA: si su mejor
    // candidato verifica lo pedido (precedencias 1 y 1b de abajo)
    // o manda la guarda de clase-sustantivo, la vía por conceptos
    // ya no puede cambiar el resultado y NO se paga (era otra
    // ronda entera de escaneos y otro pool completo compitiendo
    // por la misma base). Solo cuando los atributos no verifican
    // se paga la vía por conceptos, como antes.
    const byAttributes = await attributeSearch(
      attrs,
      locale,
      messageWords,
      sharedEvidenceIds,
    ).catch((error) => {
      console.error("[chat] fallo la búsqueda por atributos:", error);
      return null;
    });
    const attrStrong =
      byAttributes !== null &&
      byAttributes.cards.length > 0 &&
      (byAttributes.topScore ?? 0) >= 1;
    // Precedencia por fuerza de evidencia, de mayor a menor:
    // 1) atributo DURO cumplido y verificado contra la ficha
    //    (capacidad en kg, canales, solar, UPS, cable a granel,
    //    resolución en MP, tecnología IP/análoga):
    //    la interpretación no puede verificarlo ni sustituirlo, y
    //    su cumplimiento binario no depende de la frase que el
    //    intérprete emita ese turno;
    // 2) atributo cumplido CON validación cruzada: algún candidato
    //    de la vía por atributos lleva en su nombre uno de los dos
    //    primeros conceptos interpretados. Sin la cruzada, una
    //    palabra de propósito secuestraba la familia («un switch poe
    //    pa conectar camaras» detectaba familia cámara por «camaras»
    //    y devolvía cámaras cumpliendo PoE);
    // 3) conceptos con acierto de nombre;
    // 4) vista semántica sin la familia determinista (sin kind,
    //    dispositivo ni formato; marca y exclusiones intactas);
    // 5) rescate por nombre de la vía por atributos («hub»);
    // 6) lo que haya: conceptos, vista semántica, atributos.
    const hardRequested =
      attrs.capacityKg !== null ||
      attrs.channels !== null ||
      attrs.ports !== null ||
      attrs.gateType !== null ||
      attrs.solar ||
      attrs.batteryPowered ||
      attrs.powerBackup ||
      attrs.bulkCable ||
      attrs.storageDevice ||
      attrs.powerDevice ||
      attrs.networkDevice ||
      attrs.biometric ||
      attrs.photocell ||
      attrs.offlineCapable ||
      attrs.resolutionMp !== null ||
      attrs.technology !== null;
    if (attrStrong && byAttributes && hardRequested && byAttributes.topHardOk) {
      return { ...byAttributes, verified: true };
    }
    // Precedencia 1b: el mejor candidato valida TODO lo pedido
    // (también cuando lo pedido es solo blando: visión a color,
    // audio, formato…): es un hecho del catálogo igual que el de
    // la precedencia 1, y la negación literalista del modelo («no
    // tengo cámaras que se mencionen como cámara a color» sobre
    // las ColorVu) no puede vetarlo.
    if (attrStrong && byAttributes && byAttributes.topFullMatch) {
      return { ...byAttributes, verified: true };
    }
    // CLASE-SUSTANTIVO SIN VALIDACIÓN: el cliente nombró la clase
    // (disco, fuente, biométrico) y ningún producto del catálogo la
    // valida contra su nombre. La respuesta honesta es el cero con
    // derivación: las vías de conceptos y semántica solo traerían
    // la familia vecina («grabadores» por un disco que no se
    // vende suelto), que es peor que no traer nada.
    if (
      (attrs.storageDevice ||
        attrs.powerDevice ||
        attrs.networkDevice ||
        attrs.biometric) &&
      (attrs.kind === null ||
        attrs.kind === "camera" ||
        // La clase la nombra el mensaje ACTUAL y la familia
        // viene solo HEREDADA del hilo («de 6tb tienen?» tras
        // hablar del grabador): la clase de ahora manda sobre
        // la familia de antes, igual que el atributo nuevo
        // manda sobre el heredado (pasada 2, 2026-12-15).
        attrs.currentKind === null) &&
      !(byAttributes && byAttributes.topHardOk)
    ) {
      // DISCO SIN PRODUCTO SUELTO VALIDADO (auditoría ronda 2):
      // «necesito un disco de 8tb para mi grabador» no puede
      // terminar en un «no veo» seco: si hay kits o grabadores
      // configurables con ese tamaño, se ofrecen como la vía real
      // de conseguirlo, diciendo que el disco suelto de ese tamaño
      // no está publicado. El 6 TB conserva su regla absoluta: no
      // se vende en ningún formato como disco suelto y se ofrecen
      // los tamaños que sí existen.
      if (attrs.storageDevice) {
        const sizeMatch = scoringText(message).match(/\b(\d{1,2})\s?tb\b/);
        const sizeTb = sizeMatch ? parseInt(sizeMatch[1], 10) : null;
        if (sizeTb !== null && sizeTb !== 6) {
          try {
            const alternatives = await findConfigurableWithDisk(sizeTb, locale);
            if (alternatives.length > 0) {
              const ctx = await buildContextFromCards(alternatives, locale, [
                locale === "en"
                  ? `IMPORTANT: there is no standalone ${sizeTb} TB hard drive published in the catalog right now. Do NOT say only that you cannot find it: explain that these recorders and kits CAN be configured with a ${sizeTb} TB hard drive, and offer them as the way to get that capacity.`
                  : `IMPORTANTE: ahora mismo no hay un disco duro suelto de ${sizeTb} TB publicado en el catálogo. NO digas solo que no lo encuentras: explica que estos grabadores y kits SÍ se pueden configurar con un disco de ${sizeTb} TB y ofrécelos como la vía para conseguir esa capacidad.`,
              ]);
              return { ...ctx, productSearch: true };
            }
          } catch (error) {
            console.error("[chat] fallo la alternativa de disco:", error);
          }
        }
        if (sizeTb === 6) {
          return {
            cards: [],
            contextText:
              locale === "en"
                ? "STORE POLICY NOTE: the store does NOT sell 6 TB hard drives in any case. Tell the customer that clearly and offer the drive sizes the store does carry (1, 2, 4, 8 and 10 TB), which can be chosen in recorder and kit configurations."
                : "NOTA DE POLÍTICA DE LA TIENDA: la tienda NO vende discos duros de 6 TB en ningún caso. Díselo al cliente con claridad y ofrécele los tamaños que sí vende (1, 2, 4, 8 y 10 TB), que se pueden elegir en las configuraciones de grabadores y kits.",
            productSearch: true,
          };
        }
      }
      return { cards: [], contextText: "", productSearch: true };
    }
    // KIT SIN PRODUCTO-KIT EN LA MARCA PEDIDA (pasada 2,
    // 2026-12-15): la vía por atributos no encontró ningún kit
    // de esa marca porque la marca no vende producto-kit
    // («kit de alarma Ajax»: 0 productos Ajax con «kit» en el
    // nombre). Antes de pagar conceptos, se compone el sistema
    // con componentes reales de la marca (el Hub y los
    // dispositivos básicos), que es como esa marca vende el
    // sistema: negarse sin ofrecerlo era la respuesta anterior.
    if (
      attrs.kind === "kit" &&
      attrs.brandIds.length > 0 &&
      (!byAttributes || byAttributes.cards.length === 0)
    ) {
      try {
        const composed = await composeKitByComponents(attrs, message, locale);
        if (composed) return composed;
      } catch (error) {
        console.error("[chat] fallo el kit por componentes:", error);
      }
    }
    // Recién aquí, cuando los atributos no verificaron ni mandó
    // la guarda de clase, se paga la vía por CONCEPTOS (con la
    // evidencia ya calculada compartida).
    let byConcepts: ChatCatalogContext | null = null;
    if (intent && intent.concepts.length > 0) {
      try {
        byConcepts = await conceptSearch(
          attrs,
          intent,
          locale,
          sharedEvidenceIds,
        );
      } catch (error) {
        console.error("[chat] fallo la búsqueda por conceptos:", error);
      }
    }
    if (attrStrong && byAttributes) {
      const crossOk =
        !intent ||
        intent.concepts.length === 0 ||
        byAttributes.cards
          .slice(0, 3)
          .some((card) =>
            intent.concepts
              .slice(0, 2)
              .some((c) =>
                conceptMatchesText(scoringText(c), scoringText(card.name)),
              ),
          );
      if (crossOk) return byAttributes;
    }
    let semantic: ChatCatalogContext | null = null;
    if (intent && intent.concepts.length > 0 && attrs.kind !== null) {
      try {
        // La vista semántica suelta la familia determinista para
        // escapar de un secuestro por palabra de propósito, pero
        // NUNCA suelta un dispositivo de alarma que el cliente
        // nombró en ESTE mensaje: eso no es un secuestro, es el
        // pedido mismo. Soltarlo dejaba validar cámaras para
        // «sensor de inundación Hikvision» (no existe tal sensor:
        // la respuesta honesta es cero tarjetas) porque la vista
        // sin familia validaba por sopa de tokens («sensor» CMOS
        // y «agua» de la resistencia IP de las fichas de cámara).
        // Ni tampoco suelta una familia FUERTE del mensaje actual
        // (portones, videoporteros, kits, NVR/DVR literales): esa
        // familia no es un secuestro por palabra de propósito, es
        // el sustantivo del pedido, y soltarla dejaba que «barrera
        // pa controlar la entrada del parqueo» lo ganara la vista
        // sin familia con teclados de acceso (fallo en vivo
        // 2026-12-06). La vista semántica solo escapa de familias
        // DÉBILES (la «cámara» de «switch poe pa conectar camaras»).
        const strongFamily =
          attrs.currentAlarmDevice !== null ||
          (attrs.currentKind !== null &&
            attrs.currentKind === attrs.kind &&
            (attrs.kind === "intercom" ||
              attrs.kind === "gate" ||
              attrs.kind === "kit" ||
              attrs.kind === "alarm" ||
              attrs.kind === "nvr" ||
              attrs.kind === "dvr"));
        const semanticAttrs: DetectedAttributes = attrs.currentAlarmDevice
          ? { ...attrs, kind: "alarm", format: null }
          : strongFamily
            ? { ...attrs, format: null }
            : { ...attrs, kind: null, alarmDevice: null, format: null };
        semantic = await conceptSearch(semanticAttrs, intent, locale);
      } catch (error) {
        console.error("[chat] fallo la vista semántica:", error);
      }
    }
    // La vista semántica (sin la familia determinista) gana SOLO si
    // su evidencia de nombre es estrictamente mayor que la de la
    // vista con familia: es el caso del secuestro por palabra
    // genérica («timbre con camara»: la vista con familia cámara
    // validaba cámaras por «camara de seguridad» en el nombre,
    // mientras la semántica nombraba el video doorbell en el suyo).
    // En empate manda la vista con familia, que trae los filtros
    // duros de dispositivo y formato.
    if (
      semantic &&
      semantic.cards.length > 0 &&
      (semantic.topNameHits ?? 0) >= 1 &&
      (semantic.topNameHits ?? 0) > (byConcepts?.topNameHits ?? 0)
    ) {
      return semantic;
    }
    if (
      byConcepts &&
      byConcepts.cards.length > 0 &&
      (byConcepts.topNameHits ?? 0) >= 1
    ) {
      return byConcepts;
    }
    if (
      semantic &&
      semantic.cards.length > 0 &&
      (semantic.topNameHits ?? 0) >= 1
    ) {
      return semantic;
    }
    if (
      byAttributes &&
      byAttributes.cards.length > 0 &&
      (byAttributes.topRescue ?? 0) > 0
    ) {
      return byAttributes;
    }
    if (byConcepts && byConcepts.cards.length > 0) return byConcepts;
    if (semantic && semantic.cards.length > 0) return semantic;
    // Sin interpretación y con la vía por atributos solo genérica
    // (ningún atributo cumplido): el propio mensaje actúa como
    // consulta antes de resignarse a lo genérico («camaras que
    // funcionen con panel solar» sin intérprete devolvía las
    // cámaras baratas de siempre negando las solares que sí hay).
    if (
      (!intent || intent.concepts.length === 0) &&
      byAttributes &&
      (byAttributes.topScore ?? 0) === 0
    ) {
      const windows = messageWindowConcepts(message);
      if (windows.length > 0) {
        try {
          const synthetic = await conceptSearch(
            attrs,
            { concepts: windows, productType: null, structured: null },
            locale,
          );
          if (synthetic && synthetic.cards.length > 0) return synthetic;
        } catch (error) {
          console.error("[chat] fallo el rescate con el mensaje:", error);
        }
      }
    }
    if (byAttributes && byAttributes.cards.length > 0) return byAttributes;
    // Hubo intención con restricciones y ningún candidato las cumple:
    // cero tarjetas, sin relleno.
    return { cards: [], contextText: "", productSearch: true };
  }

  // Sin familia determinista (o solo marca): los conceptos interpretados
  // también resuelven el tipo de producto en lenguaje llano antes de
  // caer al respaldo por palabras clave.
  if (intent && intent.concepts.length > 0) {
    try {
      const byConcepts = await conceptSearch(
        attrs ?? emptyDetectedAttributes(),
        intent,
        locale,
      );
      if (byConcepts && byConcepts.cards.length > 0) return byConcepts;
    } catch (error) {
      console.error("[chat] fallo la búsqueda por conceptos:", error);
    }
  }

  // RESCATE CON EL PROPIO MENSAJE: si el intérprete no devolvió
  // conceptos (clasifica algunas preguntas de disponibilidad
  // «¿venden X?» como tema de tienda y no como búsqueda, y el
  // producto se quedaba sin buscar), el propio mensaje del cliente
  // es la consulta: sus ventanas de 2-3 palabras con contenido
  // actúan como conceptos contra el registro completo, con la
  // validación de siempre.
  if ((!intent || intent.concepts.length === 0) && wordCount >= 3) {
    const windows = messageWindowConcepts(message);
    if (windows.length > 0) {
      try {
        const synthetic = await conceptSearch(
          attrs ?? emptyDetectedAttributes(),
          { concepts: windows, productType: null, structured: null },
          locale,
        );
        if (synthetic && synthetic.cards.length > 0) return synthetic;
      } catch (error) {
        console.error("[chat] fallo el rescate con el mensaje:", error);
      }
    }
  }

  const cards = await searchCards(message, locale);
  const validated =
    attrs && attrs.brandIds.length > 0
      ? cards.filter((card) =>
          attrs.brandLabels.some(
            (label) => scoringText(label) === scoringText(card.brand),
          ),
        )
      : cards;
  if (validated.length === 0) {
    return {
      cards: [],
      contextText: "",
      productSearch:
        attrs !== null || (intent !== null && intent.concepts.length > 0),
    };
  }
  return buildContextFromCards(validated, locale);
}

/**
 * Punto de entrada del contexto de catálogo. Resuelve primero la
 * memoria de la sesión (los productos mostrados por turno, contra
 * el catálogo vivo) y el resumen compacto para el intérprete, corre
 * la recuperación de siempre y adjunta al resultado el estado de la
 * conversación para el modelo que redacta la respuesta.
 */
export async function buildChatCatalogContext(
  message: string,
  locale: Locale,
  historyTexts: string[] = [],
  lastAssistantText?: string,
  conversationTurns?: ChatConversationTurn[],
): Promise<ChatCatalogContext> {
  let shownTurns: ChatProductCard[][] = [];
  if (conversationTurns && conversationTurns.length > 0) {
    try {
      shownTurns = await resolveShownTurns(conversationTurns, locale);
    } catch (error) {
      console.error("[chat] fallo resolviendo lo mostrado:", error);
    }
  }
  const digest =
    conversationTurns && conversationTurns.length > 0
      ? buildConversationDigest(conversationTurns, shownTurns, locale)
      : undefined;
  const sink: { needSummary?: string | null } = {};
  const result = await buildChatCatalogContextInner(
    message,
    locale,
    historyTexts,
    lastAssistantText,
    { shownTurns, digest },
    sink,
  );
  const state = buildConversationStateText(
    shownTurns,
    sink.needSummary ?? null,
    locale,
  );
  return state ? { ...result, conversationState: state } : result;
}
