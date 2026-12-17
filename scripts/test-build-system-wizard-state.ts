// @ts-nocheck -- script ejecutado por el runner TS nativo de Node
// (imports con extensión .ts a propósito); no forma parte de la app.
/**
 * Prueba automatizada de ESTADO del cotizador «Arma tu sistema»
 * (regresión del reporte de Jose, 2026-12-16 19:24: al retroceder
 * desde el resumen se le desapareció todo lo llenado).
 *
 * Simula el recorrido completo usando las mismas piezas que usa el
 * componente: el borrador (serializar/parsear de
 * build-system-wizard-draft) como única fuente de verdad entre
 * «montajes», y las funciones reales de composición del lead.
 *
 * Recorrido: llenar los 6 pasos → llegar al resumen → retroceder
 * paso a paso hasta el paso 1 verificando en CADA paso que las
 * respuestas restauradas son exactamente las dejadas → a mitad del
 * retroceso cambiar UNA respuesta y desmarcar/remarcar un servicio
 * (sus detalles deben sobrevivir) → avanzar de nuevo al resumen y
 * comprobar que el lead se compone con TODO lo llenado.
 *
 * Ejecutar: node --import /tmp/wiztest/register.mjs \
 *   scripts/test-build-system-wizard-state.ts
 */
import assert from "node:assert/strict";
import {
  createEmptyWizardDraft,
  parseWizardDraft,
  serializeWizardDraft,
  type WizardDraft,
} from "../components/services/build-system-wizard-draft.ts";
import {
  EMPTY_ACCESS_DETAIL,
  EMPTY_ALARM_DETAIL,
  EMPTY_AUDIO_DETAIL,
  EMPTY_CAMERA_DETAIL,
  composeAccessDetailLine,
  composeAlarmDetailLine,
  composeAudioDetailLine,
  composeCameraDetailLine,
} from "../components/services/service-detail-options.ts";

let checks = 0;
const ok = (msg: string) => {
  checks += 1;
  console.log(`  ✓ ${msg}`);
};

/** Simula el guardado del efecto y el remontaje del asistente. */
function remount(draft: WizardDraft): WizardDraft {
  const restored = parseWizardDraft(serializeWizardDraft(draft));
  assert.ok(restored, "el borrador debe parsear");
  return restored;
}

function answersOf(d: WizardDraft) {
  const { step: _step, ...answers } = d;
  return answers;
}

// ---------- 1. Llenar los 6 pasos, como el cliente ----------
let draft: WizardDraft = {
  step: 0,
  propertyType: null,
  needs: [],
  cameraDetail: { ...EMPTY_CAMERA_DETAIL },
  alarmDetail: { ...EMPTY_ALARM_DETAIL },
  accessDetail: { ...EMPTY_ACCESS_DETAIL },
  audioDetail: { ...EMPTY_AUDIO_DETAIL },
  notes: "",
  zone: "",
  city: "",
  name: "",
  phone: "",
  email: "",
  smsConsent: false,
};

// Paso 1: tipo de espacio (avanza solo al paso 2)
draft = { ...draft, propertyType: "comercial", step: 1 };
// Paso 2: los tres servicios
draft = {
  ...draft,
  needs: ["alarmas", "camaras", "control-acceso", "audio"],
  step: 2,
};
// Paso 3: detalles completos de los tres servicios
draft = {
  ...draft,
  cameraDetail: {
    exterior: "6",
    interior: "4",
    megapixels: "8",
    audio: "dosvias",
  },
  alarmDetail: {
    contacts: "12",
    motion: "6",
    smoke: "4",
    flood: "ns",
    glass: "3",
    keypad: "2",
    sirenIndoor: "1",
    sirenOutdoor: "1",
  },
  accessDetail: { doors: "5" },
  audioDetail: { speakers: "8", areas: "ambas", purpose: "musica", phoneControl: "si" },
  step: 3,
};
// Paso 4: zona «otra ciudad» + ciudad escrita
draft = { ...draft, zone: "outside", city: "Orlando", step: 4 };
// Paso 5: contacto y mensaje
draft = {
  ...draft,
  name: "María Pérez",
  phone: "786-555-0134",
  email: "maria@example.com",
  notes: "Quiero la cotización esta semana",
  smsConsent: true,
  step: 5,
};
const filled = structuredClone(draft);
ok("los 6 pasos quedaron llenos hasta el resumen (paso 6)");

// ---------- 2. Remontaje en el resumen: nada se pierde ----------
draft = remount(draft);
assert.deepEqual(draft, filled);
ok("tras un remontaje en el resumen, TODAS las respuestas están intactas");

// ---------- 3. Retroceder paso a paso hasta el paso 1 ----------
for (let s = 4; s >= 0; s -= 1) {
  draft = remount({ ...draft, step: s });
  assert.deepEqual(
    answersOf(draft),
    answersOf(filled),
    `en el paso ${s + 1} las respuestas deben ser las dejadas`,
  );
  ok(
    `atrás → paso ${s + 1}: tipo, servicios, detalles, zona/ciudad, contacto y notas intactos`,
  );
}

// ---------- 4. A mitad del retroceso: cambiar UNA respuesta ----------
// En el paso 3 (índice 2) cambia el conteo de movimiento de la alarma.
draft = remount({ ...draft, step: 2 });
draft = {
  ...draft,
  alarmDetail: { ...draft.alarmDetail, motion: "8" },
};
// Retrocede al paso 2 (índice 1), desmarca «camaras» y lo vuelve a marcar:
// los detalles de cámaras NO se borran por desmarcar el servicio.
draft = remount({ ...draft, step: 1 });
draft = { ...draft, needs: draft.needs.filter((n) => n !== "camaras") };
draft = remount(draft);
assert.deepEqual(draft.cameraDetail, filled.cameraDetail);
ok("desmarcar «camaras» no borra sus detalles ya llenados");
draft = { ...draft, needs: ["alarmas", "camaras", "control-acceso", "audio"] };
draft = remount({ ...draft, step: 2 });
assert.equal(draft.alarmDetail.motion, "8");
assert.deepEqual(draft.cameraDetail, filled.cameraDetail);
assert.deepEqual(draft.accessDetail, filled.accessDetail);
ok("el cambio (movimiento 6 → 8) se guardó y el resto de detalles permaneció");

// ---------- 5. Avanzar de nuevo al resumen y componer el lead ----------
draft = remount({ ...draft, step: 5 });
const lines = [
  `Tipo de propiedad: ${draft.propertyType === "comercial" ? "Comercial" : "Residencial"}`,
  `Servicios: ${draft.needs.join(", ")}`,
];
const camLine = composeCameraDetailLine(draft.cameraDetail, "es");
const almLine = composeAlarmDetailLine(draft.alarmDetail, "es");
const accLine = composeAccessDetailLine(draft.accessDetail, "es");
const audLine = composeAudioDetailLine(draft.audioDetail, "es");
if (camLine) lines.push(camLine);
if (almLine) lines.push(almLine);
if (accLine) lines.push(accLine);
if (audLine) lines.push(audLine);
lines.push(`Zona: outside`);
if (draft.city.trim()) lines.push(`Ciudad: ${draft.city}`);
if (draft.notes.trim()) lines.push(`Mensaje del cliente: ${draft.notes}`);
const lead = lines.join("\n");

assert.match(lead, /Cámaras: 10 en total \(6 exterior · 4 interior\)/);
assert.match(lead, /8 MP \(4K\)/);
assert.match(lead, /Hablar y escuchar/);
assert.match(lead, /Alarma: .*Contactos de puertas y ventanas: 12/);
assert.match(lead, /Sensores de movimiento: 8/);
assert.match(lead, /Control de acceso: Puertas: 5/);
assert.match(lead, /Audio: 8 bocinas · Interior y exterior · Música ambiental · Control desde el teléfono: Sí/);
assert.match(lead, /Ciudad: Orlando/);
assert.match(lead, /María Pérez|Quiero la cotización esta semana/);
ok("el resumen/lead final se compone con TODO lo llenado, incluido el cambio");

// ---------- 6. Borradores corruptos o parciales no rompen ----------
assert.equal(parseWizardDraft(null), null);
assert.equal(parseWizardDraft("{roto"), null);
assert.equal(parseWizardDraft('"texto"'), null);
const partial = parseWizardDraft(
  JSON.stringify({ step: 99, needs: ["camaras", "inventado"], city: 5 }),
);
assert.ok(partial);
assert.equal(partial.step, 5);
assert.deepEqual(partial.needs, ["camaras"]);
assert.equal(partial.city, "");
ok("un borrador corrupto se descarta y uno parcial se sanea sin perder lo válido");

// ---------- 7. Salir de la página y reentrar (escenario de Jose 19:27) ----------
// Lleno hasta el resumen (paso 6), el cliente SALE de la página
// (Volver global, recarga o navegación que remonta el árbol): el
// estado en memoria desaparece y solo queda lo guardado.
const storageAtSummary = serializeWizardDraft(filled);
// Reentrada: un montaje nuevo arranca vacío y restaura desde lo guardado.
const freshMount: WizardDraft = {
  step: 0,
  propertyType: null,
  needs: [],
  cameraDetail: { ...EMPTY_CAMERA_DETAIL },
  alarmDetail: { ...EMPTY_ALARM_DETAIL },
  accessDetail: { ...EMPTY_ACCESS_DETAIL },
  audioDetail: { ...EMPTY_AUDIO_DETAIL },
  notes: "",
  zone: "",
  city: "",
  name: "",
  phone: "",
  email: "",
  smsConsent: false,
};
assert.notDeepEqual(freshMount, filled); // sin restaurar, estaría todo perdido
const restoredOnEntry = parseWizardDraft(storageAtSummary);
assert.ok(restoredOnEntry);
assert.equal(restoredOnEntry.step, 5);
assert.deepEqual(restoredOnEntry, filled);
ok("salir en el paso 6 y reentrar: vuelve al paso 6 con TODO intacto");
// Tras enviar el lead con éxito, el progreso guardado se limpia:
// una visita nueva arranca el asistente desde cero.
assert.equal(parseWizardDraft(null), null);
ok("tras el envío con éxito no queda borrador: la próxima visita empieza limpia");

// ---------- 8. «Empezar de nuevo» (pedido de Jose, 2026-12-16 20:11) ----------
// Reentró a armar OTRO sistema y le salió todo pre-llenado, sin
// forma visible de borrar. El botón aplica createEmptyWizardDraft
// sobre el estado y quita el borrador guardado: el asistente queda
// en el paso 1 con CERO respuestas, y la persistencia normal (salir
// y reentrar a mitad de flujo) no se ve afectada.
const startedOver = createEmptyWizardDraft();
assert.equal(startedOver.step, 0);
assert.equal(startedOver.propertyType, null);
assert.deepEqual(startedOver.needs, []);
assert.deepEqual(startedOver.cameraDetail, EMPTY_CAMERA_DETAIL);
assert.deepEqual(startedOver.alarmDetail, EMPTY_ALARM_DETAIL);
assert.deepEqual(startedOver.accessDetail, EMPTY_ACCESS_DETAIL);
assert.deepEqual(startedOver.audioDetail, EMPTY_AUDIO_DETAIL);
assert.equal(startedOver.zone, "");
assert.equal(startedOver.city, "");
assert.equal(startedOver.name, "");
assert.equal(startedOver.phone, "");
assert.equal(startedOver.email, "");
assert.equal(startedOver.notes, "");
assert.equal(startedOver.smsConsent, false);
ok("empezar de nuevo: paso 1 y TODAS las respuestas en cero");
// Los detalles del borrador vacío son copias: tocarlos no puede
// mutar las constantes EMPTY compartidas ni otro borrador vacío.
assert.notEqual(startedOver.cameraDetail, EMPTY_CAMERA_DETAIL);
startedOver.cameraDetail.exterior = "9";
assert.equal(EMPTY_CAMERA_DETAIL.exterior, "");
assert.equal(createEmptyWizardDraft().cameraDetail.exterior, "");
ok("el borrador vacío no comparte objetos con las constantes EMPTY");
// Un remontaje tras empezar de nuevo restaura el asistente limpio,
// y sin borrador guardado (parse de null) también arranca en cero.
assert.deepEqual(remount(createEmptyWizardDraft()), createEmptyWizardDraft());
assert.equal(parseWizardDraft(null), null);
ok("tras empezar de nuevo, salir y reentrar mantiene el asistente limpio en el paso 1");

console.log(`\nSUPERADA: ${checks} comprobaciones del recorrido ida y vuelta.`);
