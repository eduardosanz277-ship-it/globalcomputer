// @ts-nocheck -- script ejecutado por el runner TS nativo de Node
// (imports con extensión .ts a propósito); no forma parte de la app.
/**
 * Prueba automatizada del HISTORIAL del cotizador «Arma tu sistema»
 * (regresión del reporte de Jose, 2026-12-16 19:39: «cuando doy
 * atrás no me lleva un paso atrás, me lleva completo»).
 *
 * Ejercita el protocolo real de lib/wizard-step-history sobre el
 * historial REAL de un DOM (jsdom): cada paso del asistente es una
 * entrada con la misma URL y un marcador, y el cableado de
 * `popstate` replica el del componente (decideWizardPop + adopción
 * del paso, con la regla de la entrada base sin marcador).
 *
 * Recorrido exigido: desde el paso 4, atrás → paso 3 → paso 2 →
 * paso 1 → una más y sale a /services. Más: restauración con
 * entradas reconstruidas, remontaje sobre una entrada con marcador,
 * adelante tras retroceder, y el colapso del historial tras enviar
 * el lead (sin pasos fantasma).
 *
 * Ejecutar: node --import /tmp/wiztest/register.mjs \
 *   scripts/test-build-system-wizard-history.ts
 * (jsdom se toma de /tmp/backband-test, donde lo dejó la prueba de
 * la banda «Volver»; no es dependencia de la app.)
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  consumeWizardStepBack,
  decideWizardPop,
  initWizardStepHistory,
  pushWizardStepEntry,
  readWizardStepMarker,
  registerWizardStepBack,
  withWizardStepMarker,
} from "../lib/wizard-step-history.ts";

const requireFromBackbandTest = createRequire("/tmp/backband-test/package.json");
const { JSDOM } = requireFromBackbandTest("jsdom");

let checks = 0;
const ok = (msg) => {
  checks += 1;
  console.log(`  ok ${checks} - ${msg}`);
};

const WIZARD_PATH = "/services/arma-tu-sistema";
const BASE = "https://www.globalcomputersusa.com";

const tick = () => new Promise((resolve) => setTimeout(resolve, 15));

/**
 * Cableado equivalente al del componente: el estado del «asistente
 * simulado» (paso actual y lead enviado) y su manejador de
 * `popstate`, usando las funciones reales del módulo.
 */
function wireWizard(dom) {
  const win = dom.window;
  const sim = { step: 0, sent: false };
  const onPopState = (event) => {
    const marker = readWizardStepMarker(event.state);
    const decision = decideWizardPop(marker, sim.sent);
    if (decision.action === "adopt") {
      sim.step = decision.step;
      return;
    }
    if (decision.action === "collapse") {
      try {
        win.history.go(decision.goDelta);
      } catch {
        /* sin historial */
      }
      return;
    }
    if (
      marker === null &&
      !sim.sent &&
      win.location.pathname === WIZARD_PATH
    ) {
      sim.step = 0;
    }
  };
  win.addEventListener("popstate", onPopState);
  return sim;
}

function useDom(dom) {
  globalThis.window = dom.window;
  return dom.window;
}

/* ---------------------------------------------------------------- */
/* 1. Funciones puras: marcador y decisión ante un popstate          */
/* ---------------------------------------------------------------- */
console.log("Marcador y decisión (funciones puras):");
assert.equal(readWizardStepMarker(null), null);
assert.equal(readWizardStepMarker(undefined), null);
assert.equal(readWizardStepMarker("gcWizardStep"), null);
assert.equal(readWizardStepMarker({}), null);
assert.equal(readWizardStepMarker({ gcWizardStep: "3" }), null);
assert.equal(readWizardStepMarker({ gcWizardStep: -1 }), null);
assert.equal(readWizardStepMarker({ gcWizardStep: 3 }), 3);
assert.equal(readWizardStepMarker({ gcWizardStep: 2.9 }), 2);
ok("readWizardStepMarker valida tipo y rango");

const preserved = withWizardStepMarker(
  { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: 1 } },
  4,
);
assert.equal(preserved.__NA, true);
assert.deepEqual(preserved.__PRIVATE_NEXTJS_INTERNALS_TREE, { tree: 1 });
assert.equal(preserved.gcWizardStep, 4);
assert.deepEqual(withWizardStepMarker(null, 0), { gcWizardStep: 0 });
ok("withWizardStepMarker conserva las claves internas de Next");

assert.deepEqual(decideWizardPop(null, false), { action: "ignore" });
assert.deepEqual(decideWizardPop(null, true), { action: "ignore" });
assert.deepEqual(decideWizardPop(0, false), { action: "adopt", step: 0 });
assert.deepEqual(decideWizardPop(3, false), { action: "adopt", step: 3 });
assert.deepEqual(decideWizardPop(3, true), {
  action: "collapse",
  goDelta: -3,
});
assert.deepEqual(decideWizardPop(0, true), { action: "ignore" });
ok("decideWizardPop: adoptar en flujo, colapsar tras enviar, ignorar sin marcador");

/* ---------------------------------------------------------------- */
/* 2. Recorrido exigido: paso 4 → atrás paso a paso → sale           */
/* ---------------------------------------------------------------- */
console.log("Recorrido principal (llegada desde /services):");
{
  const dom = new JSDOM("", { url: `${BASE}/services` });
  const win = useDom(dom);
  const sim = wireWizard(dom);
  // La navegación por enlace a la página del asistente (entrada con
  // el estado propio de Next, sin marcador).
  win.history.pushState({ __NA: true }, "", WIZARD_PATH);
  const lengthAtEntry = win.history.length;

  const adopted = initWizardStepHistory(0);
  assert.equal(adopted, 0);
  assert.equal(readWizardStepMarker(win.history.state), 0);
  assert.equal(win.history.length, lengthAtEntry);
  ok("init en llegada nueva: marca la entrada como paso 1 sin apilar");

  // Avanzar a los pasos 2, 3 y 4 como hace advanceTo.
  for (const s of [1, 2, 3]) {
    pushWizardStepEntry(s);
    sim.step = s;
  }
  assert.equal(readWizardStepMarker(win.history.state), 3);
  assert.equal(win.history.length, lengthAtEntry + 3);
  ok("avanzar apila una entrada por paso, misma URL");

  await win.history.back();
  await tick();
  assert.equal(sim.step, 2);
  assert.equal(win.location.pathname, WIZARD_PATH);
  ok("atrás desde el paso 4 → paso 3, dentro del asistente");

  await win.history.back();
  await tick();
  assert.equal(sim.step, 1);
  ok("atrás → paso 2");

  await win.history.back();
  await tick();
  assert.equal(sim.step, 0);
  assert.equal(win.location.pathname, WIZARD_PATH);
  ok("atrás → paso 1, todavía dentro del asistente");

  await win.history.back();
  await tick();
  assert.equal(win.location.pathname, "/services");
  ok("atrás en el paso 1 → sale a /services, como siempre");

  // Adelante tras retroceder: vuelve a entrar y baja pasos.
  await win.history.forward();
  await tick();
  assert.equal(win.location.pathname, WIZARD_PATH);
  assert.equal(sim.step, 0);
  await win.history.forward();
  await tick();
  assert.equal(sim.step, 1);
  ok("adelante tras retroceder adopta los pasos en orden");
}

/* ---------------------------------------------------------------- */
/* 3. Restauración: el borrador iba por el paso 4 en una visita      */
/*    nueva a la página (aterrizaje directo)                         */
/* ---------------------------------------------------------------- */
console.log("Restauración del borrador en visita nueva:");
{
  const dom = new JSDOM("", { url: `${BASE}${WIZARD_PATH}` });
  const win = useDom(dom);
  const sim = wireWizard(dom);
  const baseLength = win.history.length;

  const adopted = initWizardStepHistory(3);
  assert.equal(adopted, 3);
  sim.step = 3;
  assert.equal(win.history.length, baseLength + 3);
  assert.equal(readWizardStepMarker(win.history.state), 3);
  ok("init reconstruye las entradas intermedias del paso restaurado");

  await win.history.back();
  await tick();
  assert.equal(sim.step, 2);
  await win.history.back();
  await tick();
  assert.equal(sim.step, 1);
  await win.history.back();
  await tick();
  assert.equal(sim.step, 0);
  assert.equal(win.location.pathname, WIZARD_PATH);
  ok("atrás baja paso a paso también en la visita restaurada");
}

/* ---------------------------------------------------------------- */
/* 4. Remontaje sobre una entrada con marcador: el marcador manda    */
/* ---------------------------------------------------------------- */
console.log("Remontaje / vuelta a la página con marcador:");
{
  const dom = new JSDOM("", { url: `${BASE}${WIZARD_PATH}` });
  const win = useDom(dom);
  wireWizard(dom);
  initWizardStepHistory(0);
  pushWizardStepEntry(1);
  pushWizardStepEntry(2);
  const lengthBefore = win.history.length;

  // Remontaje (p. ej. travesía de Next que restaura la página): el
  // init NO debe apilar nada y debe adoptar el marcador vigente,
  // aunque el «borrador» que se le pase diga otro paso.
  const adopted = initWizardStepHistory(0);
  assert.equal(adopted, 2);
  assert.equal(win.history.length, lengthBefore);
  ok("con marcador presente, init lo adopta y no apila entradas");
}

/* ---------------------------------------------------------------- */
/* 5. Entrada base sin marcador (commit de Next que lo borró):       */
/*    un popstate que sigue en la ruta del asistente = paso 1        */
/* ---------------------------------------------------------------- */
console.log("Entrada base sin marcador:");
{
  const dom = new JSDOM("", { url: `${BASE}/services` });
  const win = useDom(dom);
  const sim = wireWizard(dom);
  // Entrada base del asistente con estado SOLO de Next (sin
  // marcador), como queda si un commit lo reescribe.
  win.history.pushState({ __NA: true }, "", WIZARD_PATH);
  pushWizardStepEntry(1);
  sim.step = 1;

  await win.history.back();
  await tick();
  assert.equal(win.location.pathname, WIZARD_PATH);
  assert.equal(sim.step, 0);
  ok("popstate sin marcador pero en la ruta del asistente → paso 1");
}

/* ---------------------------------------------------------------- */
/* 6. Tras enviar el lead: el historial no deja pasos fantasma       */
/* ---------------------------------------------------------------- */
console.log("Colapso tras enviar el lead:");
{
  const dom = new JSDOM("", { url: `${BASE}/services` });
  const win = useDom(dom);
  const sim = wireWizard(dom);
  win.history.pushState({ __NA: true }, "", WIZARD_PATH);
  initWizardStepHistory(0);
  for (const s of [1, 2, 3]) {
    pushWizardStepEntry(s);
    sim.step = s;
  }
  sim.sent = true;

  // Una sola pulsación de atrás: el popstate cae en el paso 3 y la
  // decisión de colapso salta directo a la entrada base.
  await win.history.back();
  await tick();
  await tick();
  assert.equal(win.location.pathname, WIZARD_PATH);
  assert.equal(readWizardStepMarker(win.history.state), 0);
  ok("tras enviar, un atrás salta a la entrada base (sin pasos fantasma)");

  await win.history.back();
  await tick();
  assert.equal(win.location.pathname, "/services");
  ok("el siguiente atrás ya sale a /services, como antes de la corrección");
}

/* ---------------------------------------------------------------- */
/* 7. El manejador que consulta el «Volver» global                   */
/* ---------------------------------------------------------------- */
console.log("Manejador de paso atrás del «Volver» global:");
{
  assert.equal(consumeWizardStepBack(), false);
  let calls = 0;
  const unregister = registerWizardStepBack(() => {
    calls += 1;
  });
  assert.equal(consumeWizardStepBack(), true);
  assert.equal(calls, 1);
  unregister();
  assert.equal(consumeWizardStepBack(), false);
  ok("sin asistente no consume; registrado consume una vez por toque; al desregistrar vuelve a no consumir");
}

console.log(`\n${checks} comprobaciones superadas.`);
