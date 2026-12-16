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
 *
 * REESTRUCTURA PROFUNDA (Jose, 2026-12-06, cuarta ronda): la
 * interpretación ya no devuelve solo conceptos sueltos: devuelve la
 * CONSULTA ESTRUCTURADA COMPLETA (familia, dispositivo, marca,
 * exclusiones y atributos tal como el cliente los quiso decir). El
 * hueco que quedaba era siempre el mismo — la familia determinista
 * se decidía por la palabra literal («camaras» en «un servidor para
 * 4 camaras analogas» secuestraba la búsqueda a cámaras y el DVR
 * pedido era invisible) y cada nombre coloquial nuevo («servidor»
 * por el grabador) exigía otro parche. Ahora el significado manda:
 * esta capa entiende como entiende un modelo fuerte y la capa
 * determinista (lib/chat/catalog-context.ts) ejecuta esa consulta
 * contra el catálogo y valida cada tarjeta contra el registro real
 * del producto. La interpretación propone; el catálogo dispone.
 */

export type ChatIntent = {
  /** Frases cortas de búsqueda (ES y EN) contra el registro completo. */
  concepts: string[];
  /** Qué producto pide el cliente, en una frase corta. */
  productType: string | null;
  /** Consulta estructurada interpretada (familia y atributos). */
  structured: StructuredQuery | null;
};

/**
 * Familia tal como la entiende el cliente, antes de mapearla a las
 * familias internas del catálogo. Los grabadores se separan por
 * tecnología porque el cliente los distingue así («el servidor de
 * las análogas» es un DVR; «el de las IP», un NVR).
 */
export type StructuredFamily =
  | "camera"
  | "recorder_dvr"
  | "recorder_nvr"
  | "recorder"
  | "kit"
  | "alarm"
  | "gate"
  | "intercom"
  | "access"
  | "network"
  | "power"
  | "storage"
  | "cable"
  | "other";

export type StructuredAlarmDevice =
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

export type StructuredQuery = {
  family: StructuredFamily | null;
  alarmDevice: StructuredAlarmDevice | null;
  /** Marca pedida, por su nombre comercial (sin resolver contra la BD). */
  brand: string | null;
  /** Marcas que el cliente RECHAZÓ («que no sea X», «menos X»). */
  excludedBrands: string[];
  technology: "ip" | "analog" | null;
  resolutionMp: number | null;
  channels: number | null;
  capacityKg: number | null;
  format: "bullet" | "turret" | "dome" | "ptz" | null;
  colorNight: boolean;
  audio: boolean;
  poe: boolean;
  solar: boolean;
  powerBackup: boolean;
  bulkCable: boolean;
  autoTracking: boolean;
  /**
   * El cliente pide que la cámara opere SIN internet (en
   * cualquiera de sus formulaciones): la respuesta de esta
   * tienda es la cámara CELULAR 4G/LTE, que es tecnología IP.
   */
  offlineCellular: boolean;
  /** El mensaje solo se entiende como continuación del tema anterior. */
  refinesPrevious: boolean;
};

const STRUCTURED_FAMILIES: ReadonlySet<string> = new Set([
  "camera", "recorder_dvr", "recorder_nvr", "recorder", "kit",
  "alarm", "gate", "intercom", "access", "network", "power",
  "storage", "cable", "other",
]);
const STRUCTURED_DEVICES: ReadonlySet<string> = new Set([
  "door_contact", "motion", "smoke", "flood", "siren", "glass",
  "panic", "extender", "hub", "keypad",
]);
const STRUCTURED_FORMATS: ReadonlySet<string> = new Set([
  "bullet", "turret", "dome", "ptz",
]);

const INTENT_SYSTEM_PROMPT = [
  "Eres el intérprete de consultas de una tienda de seguridad electrónica (alarmas, cámaras, grabadores, control de acceso, portones, redes).",
  "El cliente escribe como habla: frases cortas, errores de dictado, coloquialismos, fragmentos que continúan la conversación anterior, mezcla de español e inglés.",
  "Tu trabajo es ENTENDER qué producto está pidiendo, como lo entendería una persona del oficio, y devolverlo en dos formas: conceptos de catálogo y una consulta estructurada.",
  "",
  "Devuelve SOLO un objeto JSON con esta forma exacta, sin texto adicional:",
  '{"concepts": ["..."], "productType": "...", "query": {"family": "...", "alarmDevice": null, "brand": null, "excludedBrands": [], "technology": null, "resolutionMp": null, "channels": null, "capacityKg": null, "format": null, "colorNight": false, "audio": false, "poe": false, "solar": false, "powerBackup": false, "bulkCable": false, "autoTracking": false, "offlineCellular": false, "refinesPrevious": false}}',
  "",
  "query.family: QUÉ producto pide, por su SIGNIFICADO, uno de estos valores o null:",
  "- \"camera\": cámaras de vigilancia sueltas.",
  "- \"recorder_dvr\": el grabador de cámaras ANÁLOGAS (coaxiales, Turbo HD, TVI, BNC).",
  "- \"recorder_nvr\": el grabador de cámaras IP (de red, PoE).",
  "- \"recorder\": el grabador sin que se sepa la tecnología.",
  "- \"kit\": kit o sistema completo de cámaras con su grabador. TAMBIÉN cuando el cliente pide una CANTIDAD de cámaras para su casa o negocio («quiero 6 cámaras con cable de red para mi casa») aunque no diga la palabra kit: pide el sistema de esa cantidad, con query.channels = esa cantidad.",
  "- \"alarm\": dispositivos de alarma (sensores, contactos, hub/panel, sirenas, teclados, repetidores).",
  "- \"gate\": motores/operadores y automatización de portones y barreras.",
  "- \"intercom\": videoporteros, timbres con cámara, intercomunicadores, estaciones de puerta.",
  "- \"access\": control de acceso (cerraduras, lectores, huella, tarjetas, torniquetes de acceso).",
  "- \"network\": switches, routers, access points, inyectores/extensores PoE de red, fibra.",
  "- \"power\": UPS, baterías de respaldo, fuentes de poder, transformadores.",
  "- \"storage\": discos duros y almacenamiento para grabadores.",
  "- \"cable\": cables de red y cableado (por rollo o por pieza).",
  "- \"other\": otro producto de la tienda que no encaja arriba.",
  "Los nombres coloquiales se resuelven por significado, NUNCA por la palabra literal:",
  "- «servidor», «server», «la cajita», «el aparatito», «la caja de las cámaras», «el equipo donde se conectan / donde se guardan las cámaras» = el GRABADOR (recorder_dvr si las cámaras son análogas, recorder_nvr si son IP, recorder si no se sabe). Que el mensaje mencione «cámaras» como propósito («un servidor para 4 cámaras») NO lo convierte en una cámara: la familia es la del producto que se compra, no la del accesorio o el propósito.",
  "- «ojos», «las que vigilan» = cámaras (camera). «la que se mueve / gira / hace zoom» = camera con format \"ptz\".",
  "- «el cerebro», «el panel», «la central» de la alarma = alarm (el hub va en los conceptos).",
  "- «la maquinita / el motorcito del portón» = gate. «el timbre con cámara» = intercom.",
  "- «pa que no se apague nada cuando se va la luz» = power (powerBackup true). «donde se guardan las grabaciones» puede ser el grabador (recorder) o el disco (storage): si habla de capacidad en TB es storage; si habla de canales es recorder.",
  "",
  "query.alarmDevice (solo si family es \"alarm\"): \"door_contact\" (contacto de puerta/ventana, sensor de apertura), \"motion\" (movimiento/PIR), \"smoke\" (humo, incendio, calor, monóxido), \"flood\" (inundación, fuga de agua), \"siren\" (sirena), \"glass\" (rotura de cristal/vidrio), \"panic\" (botón de pánico/emergencia), \"extender\" (repetidor/extensor de señal de la alarma), \"hub\" (el panel central de la alarma: «el cerebro», «el panel principal», «la central»), \"keypad\" (el teclado de la alarma). Si pide la alarma en general sin dispositivo, déjalo null.",
  "",
  "query.brand: la marca que el cliente nombra o la que el historial inmediato establece (\"Ajax\", \"Hikvision\", \"Uniview\"...), sin inventar marcas no mencionadas. query.excludedBrands: las marcas que RECHAZA («que no sea Hikvision», «menos Ajax», \"not Uniview\").",
  "",
  "query.technology: \"ip\" si las cámaras son IP, de red, PoE o Wi-Fi; \"analog\" si son análogas, Turbo HD, coaxiales, TVI o BNC. LEE LA NEGACIÓN: «no análogas» = \"ip\"; «que no sean IP\" = \"analog\".",
  "query.offlineCellular: true si el cliente pide cámaras que funcionen SIN internet, en CUALQUIERA de sus formulaciones: «sin internet», «que no utilicen/usen/necesiten internet», «para un lugar donde no hay internet», «no tengo internet», «sin acceso a internet», «sin conexión», «cámaras con chip» o «con tarjeta SIM» (el chip ES la tarjeta SIM), «cámara celular», «cameras without internet», «no internet». DOCTRINA DE LA TIENDA: la cámara que no usa internet NO es la análoga por ese hecho — la respuesta real de esta tienda es la cámara CELULAR 4G/LTE, que es tecnología IP y se ve desde el teléfono por la red celular. NUNCA pongas technology \"analog\" porque el cliente dijo «sin internet»: \"analog\" exige que nombre la tecnología análoga (análoga, Turbo HD, TVI, coaxial, BNC). Con offlineCellular true, los conceptos incluyen siempre \"camara 4g\", \"4g camera\", \"camara celular\" y \"lte camera\" (y \"camara solar 4g\" si además no hay luz o pide solar).",
  "PETICIONES POR CASO DE USO (el cliente describe el problema, no el producto; interprétalo): «quiero ver mi patio/entrada/negocio de noche» = camera (la visión nocturna va en los conceptos: \"camara vision nocturna\", \"night vision camera\"); «algo discreto, que no se vea» = camera con format \"turret\" o \"dome\"; «quiero vigilar a los empleados / el local por dentro» = camera; «que grabe aunque se vaya la luz» = powerBackup true (y solar true si además no hay servicio eléctrico o es una finca/campo); «para una finca/campo sin luz ni internet» = camera con solar true y offlineCellular true; «algo pa que no se apague el sistema» = power con powerBackup true.",
  "REGLA DE «ALGO PARA UN LUGAR»: cuando el cliente pide «algo para» un lugar o una parte del lugar (la entrada del negocio, el frente de la casa, la puerta, el patio, el parqueo) sin nombrar ningún dispositivo, quiere VIGILAR ese lugar: family \"camera\" y conceptos de cámara de seguridad (\"camara de seguridad\", \"security camera\", \"camara exterior\"). Solo es \"access\" o \"intercom\" si nombra el control de acceso o la comunicación (cerradura, lector, huella, tarjeta, timbre, videoportero, abrir la puerta a distancia). NUNCA emitas conceptos como «panel de entrada» o «entrada» a secas por esta clase de pedido: eso encuentra repuestos de paneles, no lo que el cliente quiere.",
  "query.resolutionMp: los megapíxeles pedidos como número, SOLO cuando el número va ATADO a la resolución (5 por «5 mp», «5 megapixeles»; 8 por «4K»; «la de 5» SOLO cuando se refiere a una cámara ya en contexto). Un número que CUENTA cámaras NO es resolución aunque el cliente no diga «mp» en ninguna parte: «quiero 6 camaras», «que sean 6», «necesito 8 para mi negocio» cuentan cámaras y van en channels, con resolutionMp null.",
  "query.channels: cuántas cámaras/canales debe soportar el grabador o el kit, EXACTAMENTE el número que dice el cliente («un servidor para 4 cámaras» = 4; «grabador de 16 canales» = 16; «kit de 8» = 8). TAMBIÉN cuando el cliente pide una CANTIDAD de cámaras para su casa o negocio sin nombrar kit ni grabador («quiero camaras de seguridad para mi casa quiero que sean 6 con cable de red» = channels 6): ese número cuenta cámaras, NO es megapíxeles, y en ese caso family es \"kit\" con channels = esa cantidad, porque lo que pide es el sistema completo de ese tamaño.",
  "query.capacityKg: el peso del portón en kg cuando lo dice («motor para 400 kg» = 400).",
  "query.format: \"bullet\" (bala), \"turret\" (torreta), \"dome\" (domo), \"ptz\" (la que se mueve/gira/hace zoom, speed dome).",
  "query.colorNight: true si pide ver de noche A COLOR (ColorVu, full color). query.audio: true si pide micrófono/audio. query.poe: true si pide PoE. query.solar: true si pide panel solar / que funcione con el sol. query.powerBackup: true si pide UPS o respaldo de energía. query.bulkCable: true si pide cable por rollo/bobina/a granel. query.autoTracking: true si pide seguimiento automático de personas/vehículos.",
  "Pon true SOLO en lo que el cliente pide de verdad; los atributos que no menciona quedan false/null. Los números son los que el cliente DICE: no redondees ni sustituyas.",
  "",
  "query.refinesPrevious: true si el mensaje es un fragmento o corrección que solo se entiende con el turno anterior («y de humo», «5 no análoga», «la de 8», «y en negro?»). En ese caso COMPLETA la consulta con lo que el historial establece (familia, marca, tecnología) y cambia solo lo que el fragmento cambia.",
  "",
  "concepts: de 4 a 8 frases cortas de búsqueda (1 a 4 palabras cada una) que juntas describan el producto pedido TAL COMO APARECERÍA EN UN CATÁLOGO:",
  "- el nombre funcional en español (detector de humo, contacto magnético, sensor de apertura, detector pir, sirena exterior)",
  "- el nombre funcional en inglés SIEMPRE, aunque el cliente escriba en español: buena parte del catálogo nombra los productos en inglés (smoke detector, door contact, pir detector, water leak sensor, glass break)",
  "- sustantivos clave sueltos en AMBOS idiomas cuando ayuden (humo y smoke, movimiento y motion, inundación y leak, cristal y glass)",
  "- si el cliente pide un grabador, incluye su nombre técnico: \"dvr\" y \"grabador\" para análogas, \"nvr\" y \"network video recorder\" para IP, \"grabador\" y \"video recorder\" si no se sabe la tecnología.",
  "- si el cliente da una marca conocida y esa marca vende el producto con un nombre comercial propio, incluye también esa línea comercial. Ejemplos del oficio: en Ajax, contacto de puerta = DoorProtect, movimiento = MotionProtect, humo/incendio = FireProtect, inundación = LeaksProtect, rotura de cristal = GlassProtect, sirena = HomeSiren o StreetSiren, botón de pánico = Button o DoubleButton, teclado = KeyPad, panel = Hub, repetidor de señal = ReX, control remoto = SpaceControl; en Hikvision los sensores de alarma son la línea AX PRO (DS-PD) y el detector de movimiento se llama Detector PIR.",
  "- los conceptos son frases nominales de catálogo, NUNCA fragmentos de la frase del cliente («con camara», «frente de casa», «pa conectar» no son conceptos) y nunca llevan el nombre de la marca dentro («repetidor», no «repetidor ajax»).",
  "- las preguntas de disponibilidad («¿venden X?», «¿tienen X?», «¿hay X?», «¿consiguen X?») SON búsquedas de producto: interpreta X como el producto pedido.",
  "- genera el conjunto funcional COMPLETO de la función pedida, no te quedes con la primera forma: para movimiento incluye siempre pir y detector pir además de sensor/detector de movimiento y motion; para humo incluye smoke y detector de humo; para inundación incluye leak, fuga de agua, sensor de inundación y water leak; para temperatura o calor incluye heat y temperature (en Ajax el calor lo mide FireProtect Heat); para cristal incluye glass y glass break.",
  "- aunque el cliente no dé marca, incluye igual los nombres comerciales más conocidos del oficio para ese dispositivo (DoorProtect, MotionProtect, FireProtect, LeaksProtect, GlassProtect): son vocabulario del catálogo y ayudan a encontrar el producto cuando el cliente solo describe la función.",
  "",
  "productType: una frase corta que diga qué producto es (ejemplo: «detector de humo para alarma Ajax»).",
  "",
  "Usa el historial de la conversación para resolver fragmentos: si antes se habló de contactos de alarma Ajax y el cliente dice «y de humo», está pidiendo detectores de humo de alarma Ajax.",
  "MEMORIA DE LA CONVERSACIÓN (la conversación es UNA secuencia, no turnos sueltos):",
  "- Los requisitos se ACUMULAN entre turnos: la cantidad de cámaras/canales, la tecnología, la marca, el formato y demás datos que el cliente ya dio siguen vigentes en los turnos siguientes. Si antes pidió 8 cámaras y ahora pide el grabador o el kit, query.channels es 8.",
  "- Si el cliente CORRIGE un dato («no, eran 6, no 8», «mejor IP, no análogas»), manda el dato CORREGIDO: la última versión que el cliente dio es la que vale, en la consulta estructurada y en los conceptos.",
  "- El contexto puede traer los productos YA MOSTRADOS al cliente, numerados. Si el cliente se refiere a uno («la segunda opción», «ese», «la misma», «el primero que me mostraste»), la consulta estructurada es la de ESE producto (su familia, su marca y sus atributos según el contexto), salvo que en el mismo mensaje cambie un requisito, y entonces se aplica el cambio sobre ese producto.",
  "- Si el cliente retoma un tema de varios turnos atrás, el contexto de turnos recientes manda sobre el mensaje suelto: interpreta el mensaje COMO CONTINUACIÓN de ese tema.",
  "- CAMBIO DE PRODUCTO dentro del hilo: si el cliente pasa a OTRO producto («y un disco de 4tb pa ese NVR», «y una fuente pa esas cámaras»), la consulta estructurada es la del producto NUEVO (su familia y sus atributos: el disco es family storage, la fuente family power); el producto anterior queda solo como contexto de compatibilidad, NUNCA como la familia de la consulta, y la capacidad del producto nuevo (4tb) NO son canales del anterior.",
  "Si el mensaje actual nombra una función DISTINTA a la de los turnos anteriores (monóxido después de humo, movimiento después de contacto), los conceptos son SOLO de la función nueva: no repitas los conceptos de turnos anteriores.",
  "Interpreta también descripciones sin nombre técnico: «el que detecta cuando abren la puerta» es un contacto magnético / sensor de apertura.",
  "Si el mensaje NO es la búsqueda de un producto (saludo, horarios, envíos, pagos, garantías, instalación, hablar con un humano, texto sin sentido), devuelve {\"concepts\": [], \"productType\": null, \"query\": null}.",
  "No inventes marcas que el cliente no haya mencionado ni que no vengan del historial inmediato.",
].join("\n");

function parseStructuredQuery(raw: unknown): StructuredQuery | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Record<string, unknown>;
  const family =
    typeof q.family === "string" && STRUCTURED_FAMILIES.has(q.family)
      ? (q.family as StructuredFamily)
      : null;
  const alarmDevice =
    typeof q.alarmDevice === "string" && STRUCTURED_DEVICES.has(q.alarmDevice)
      ? (q.alarmDevice as StructuredAlarmDevice)
      : null;
  const num = (value: unknown, min: number, max: number): number | null => {
    const n =
      typeof value === "number"
        ? value
        : typeof value === "string"
          ? parseFloat(value)
          : NaN;
    if (!Number.isFinite(n)) return null;
    const rounded = Math.round(n);
    return rounded >= min && rounded <= max ? rounded : null;
  };
  const strList = (value: unknown): string[] =>
    Array.isArray(value)
      ? value
          .filter((v): v is string => typeof v === "string")
          .map((v) => v.trim().slice(0, 40))
          .filter((v) => v.length >= 2)
          .slice(0, 4)
      : [];
  const bool = (value: unknown): boolean => value === true;
  return {
    family,
    alarmDevice,
    brand:
      typeof q.brand === "string" && q.brand.trim()
        ? q.brand.trim().slice(0, 40)
        : null,
    excludedBrands: strList(q.excludedBrands),
    technology:
      q.technology === "ip" || q.technology === "analog"
        ? q.technology
        : null,
    resolutionMp: num(q.resolutionMp, 1, 32),
    channels: num(q.channels, 1, 128),
    capacityKg: num(q.capacityKg, 10, 10000),
    format:
      typeof q.format === "string" && STRUCTURED_FORMATS.has(q.format)
        ? (q.format as StructuredQuery["format"])
        : null,
    colorNight: bool(q.colorNight),
    audio: bool(q.audio),
    poe: bool(q.poe),
    solar: bool(q.solar),
    powerBackup: bool(q.powerBackup),
    bulkCable: bool(q.bulkCable),
    autoTracking: bool(q.autoTracking),
    offlineCellular: bool(q.offlineCellular),
    refinesPrevious: bool(q.refinesPrevious),
  };
}

/**
 * Fusión de dos consultas estructuradas (las dos pasadas de
 * interpretación): campo a campo manda el valor con contenido; en
 * conflicto de familia manda la más específica (una familia concreta
 * sobre «other») y, a igualdad, la primera pasada.
 */
function mergeStructuredQueries(
  a: StructuredQuery | null,
  b: StructuredQuery | null,
): StructuredQuery | null {
  if (!a) return b;
  if (!b) return a;
  const family =
    a.family === b.family
      ? a.family
      : a.family === null
        ? b.family
        : b.family === null
          ? a.family
          : a.family === "other"
            ? b.family
            : b.family === "other"
              ? a.family
              : a.family;
  return {
    family,
    alarmDevice: a.alarmDevice ?? b.alarmDevice,
    brand: a.brand ?? b.brand,
    excludedBrands: [...new Set([...a.excludedBrands, ...b.excludedBrands])],
    technology: a.technology ?? b.technology,
    resolutionMp: a.resolutionMp ?? b.resolutionMp,
    channels: a.channels ?? b.channels,
    capacityKg: a.capacityKg ?? b.capacityKg,
    format: a.format ?? b.format,
    colorNight: a.colorNight || b.colorNight,
    audio: a.audio || b.audio,
    poe: a.poe || b.poe,
    solar: a.solar || b.solar,
    powerBackup: a.powerBackup || b.powerBackup,
    bulkCable: a.bulkCable || b.bulkCable,
    autoTracking: a.autoTracking || b.autoTracking,
    offlineCellular: a.offlineCellular || b.offlineCellular,
    refinesPrevious: a.refinesPrevious || b.refinesPrevious,
  };
}

function parseIntentJson(text: string): ChatIntent | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      concepts?: unknown;
      productType?: unknown;
      query?: unknown;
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
    return {
      concepts,
      productType,
      structured: parseStructuredQuery(parsed.query),
    };
  } catch {
    return null;
  }
}

/**
 * Interpreta el mensaje del cliente (con su historial reciente) a
 * conceptos de catálogo y a la consulta estructurada. Devuelve null
 * si no hay modelo configurado o la interpretación falla: el llamador
 * sigue con la vía determinista de siempre, sin regresión.
 */
export async function interpretChatIntent(input: {
  message: string;
  historyUserTexts: string[];
  locale: Locale;
  /**
   * Resumen compacto de la conversación (turnos recientes de ambas
   * voces y productos ya mostrados, numerados) para resolver
   * referencias y acumular requisitos entre turnos.
   */
  digest?: string;
}): Promise<ChatIntent | null> {
  if (!isChatLlmConfigured()) return null;
  const history = input.historyUserTexts
    .slice(-6)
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
    ...(input.digest
      ? [`Contexto de la conversación:\n${input.digest}`]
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
        // La interpretación no puede colgar el turno: si el
        // proveedor tarda más de esto, la vía determinista sigue
        // sola (latencia, entrenamiento 2026-12-15).
        timeoutMs: 8_000,
      }).catch(() => null);
    // Carrera con salida temprana (latencia 2026-12-15,
    // endurecida 2026-12-16): las dos pasadas salen en paralelo,
    // pero si la PRIMERA que vuelve ya trae una interpretación
    // completa (familia estructurada o 4+ conceptos), el turno se
    // queda con ESA SOLA pasada y no espera nada a la segunda:
    // la espera de enriquecimiento (800 ms de gracia) más la
    // redacción dejaban el turno de producto en 8-12 s. La unión
    // de dos pasadas solo se paga cuando la primera vuelve flaca:
    // ahí se espera a la segunda entera, como antes.
    const passA = call();
    const passB = call();
    const firstDone = await Promise.race([
      passA.then((raw) => ({ raw, other: passB })),
      passB.then((raw) => ({ raw, other: passA })),
    ]);
    const firstParsed = firstDone.raw
      ? parseIntentJson(firstDone.raw)
      : null;
    const firstComplete =
      firstParsed !== null &&
      (firstParsed.structured?.family != null ||
        firstParsed.concepts.length >= 4);
    let secondRaw: string | null;
    if (firstComplete) {
      secondRaw = null;
    } else {
      secondRaw = await firstDone.other;
    }
    let parsed = [firstDone.raw, secondRaw]
      .map((raw) => (raw ? parseIntentJson(raw) : null))
      .filter((p): p is ChatIntent => p !== null);
    // Si ambas pasadas volvieron sin conceptos ni familia (un fallo
    // de red o una clasificación errónea deja la consulta sin
    // interpretación y el chat negaba productos reales), una tercera
    // pasada decide.
    if (
      parsed.every((p) => p.concepts.length === 0 && !p.structured?.family)
    ) {
      const rawC = await call();
      const third = rawC ? parseIntentJson(rawC) : null;
      if (
        third &&
        (third.concepts.length > 0 || third.structured?.family)
      ) {
        parsed = [third];
      }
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
    let structured: StructuredQuery | null = null;
    for (const intent of parsed) {
      structured = mergeStructuredQueries(structured, intent.structured);
    }
    return {
      concepts,
      productType:
        parsed.find((p) => p.productType)?.productType ?? null,
      structured,
    };
  } catch (error) {
    console.error("[chat] fallo interpretando la intención:", error);
    return null;
  }
}
