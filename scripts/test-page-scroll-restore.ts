// @ts-nocheck -- script ejecutado por el runner TS nativo de Node
// (imports con extensión .ts a propósito); no forma parte de la app.
/**
 * Prueba de la memoria de posiciones de scroll de las llegadas «Volver»
 * (`lib/page-scroll`), regresión del reporte de Jose del 2026-12-16
 * 19:39 (en video): estando ARRIBA en la página de Alarmas tocó el
 * «Volver» del sitio y aterrizó en el FONDO del índice de servicios (se
 * veía el pie con los medios de pago), con el desplazamiento heredado de
 * otra visita, y tuvo que subir él mismo hasta la lista de servicios.
 *
 * La regla que se prueba: al volver con la banda, la página destino se
 * muestra donde el usuario la dejó en esta sesión; si no hay posición
 * registrada de esa página, ARRIBA del todo; nunca con el desplazamiento
 * de otra página. Se prueban las decisiones de `planBandArrivalScroll`
 * (la pieza que `ScrollToTopOnPathname` ejecuta al aterrizar) y el
 * guardado/lectura de posiciones, con un `sessionStorage` simulado.
 *
 * Ejecutar: node --import /tmp/wiztest/register.mjs \
 *   scripts/test-page-scroll-restore.ts
 */
import assert from "node:assert/strict";

/* --- Entorno mínimo: la lib solo toca `window.sessionStorage` -------- */
class SessionStorageShim {
  #map = new Map();
  getItem(key) {
    return this.#map.has(key) ? this.#map.get(key) : null;
  }
  setItem(key, value) {
    this.#map.set(key, String(value));
  }
  removeItem(key) {
    this.#map.delete(key);
  }
  clear() {
    this.#map.clear();
  }
}
const storage = new SessionStorageShim();
globalThis.window = { sessionStorage: storage };

const {
  savePageScroll,
  readPageScroll,
  planBandArrivalScroll,
  markBandArrivalScrollApplied,
} = await import("../lib/page-scroll.ts");

const SERVICES = "/services";
const ALARMS = "/services/alarmas-de-seguridad";
let checks = 0;
const ok = (name, fn) => {
  fn();
  checks += 1;
  console.log(`ok ${checks} - ${name}`);
};

/* --- Guardado y lectura de posiciones -------------------------------- */
ok("guardar y leer la posición de una página", () => {
  storage.clear();
  savePageScroll(SERVICES, 1400);
  assert.equal(readPageScroll(SERVICES)?.y, 1400);
});

ok("la posición se redondea y nunca es negativa", () => {
  savePageScroll(ALARMS, 250.6);
  assert.equal(readPageScroll(ALARMS)?.y, 251);
  savePageScroll(ALARMS, -20);
  assert.equal(readPageScroll(ALARMS)?.y, 0);
});

ok("una página nunca vista no tiene posición", () => {
  assert.equal(readPageScroll("/services/control-de-acceso"), null);
});

ok("el mapa está acotado (las entradas viejas salen)", () => {
  storage.clear();
  for (let i = 0; i < 45; i += 1) savePageScroll(`/pagina-${i}`, i * 10);
  assert.equal(readPageScroll("/pagina-0"), null);
  assert.equal(readPageScroll("/pagina-44")?.y, 440);
});

ok("un storage corrupto no rompe la lectura", () => {
  storage.setItem("gc:page-scroll:v1", "{no-es-json");
  assert.equal(readPageScroll(SERVICES), null);
});

/* --- El plan de aterrizaje de un «Volver» ---------------------------- */
const now = Date.now();

ok("sin llegada de la banda no hay plan (la navegación manda lo suyo)", () => {
  storage.clear();
  savePageScroll(SERVICES, 900);
  assert.equal(planBandArrivalScroll(SERVICES, null, now), null);
});

ok("una llegada a OTRA página no se aplica a esta", () => {
  assert.equal(
    planBandArrivalScroll(SERVICES, { href: ALARMS, at: now }, now),
    null,
  );
});

ok("una llegada vieja (fuera de la ventana de frescura) no se aplica", () => {
  assert.equal(
    planBandArrivalScroll(SERVICES, { href: SERVICES, at: now - 120_000 }, now),
    null,
  );
});

/* El caso del video: Jose dejó el índice de servicios arriba (o sin
 * registro útil) y el «Volver» debe abrirlo ARRIBA, no en el pie. */
ok("CASO DEL VIDEO: dejó Servicios arriba → el plan es arriba del todo", () => {
  storage.clear();
  savePageScroll(SERVICES, 0);
  const plan = planBandArrivalScroll(
    SERVICES,
    { href: SERVICES, at: Date.now() },
    Date.now(),
  );
  assert.equal(plan?.kind, "top");
});

ok("CASO DEL VIDEO sin registro previo → el plan también es arriba", () => {
  storage.clear();
  const plan = planBandArrivalScroll(
    SERVICES,
    { href: SERVICES, at: Date.now() },
    Date.now(),
  );
  assert.equal(plan?.kind, "top");
});

/* El caso contrario: dejó Servicios a mitad de scroll, fue a otra
 * página y volvió → aterriza en esa misma posición. */
ok("CASO CONTRARIO: dejó Servicios a mitad → se restaura esa posición", () => {
  storage.clear();
  savePageScroll(SERVICES, 1400);
  const plan = planBandArrivalScroll(
    SERVICES,
    { href: SERVICES, at: Date.now() },
    Date.now(),
  );
  assert.deepEqual(plan, {
    kind: "restore",
    y: 1400,
    arrivalAt: plan.arrivalAt,
  });
});

ok("una posición guardada DESPUÉS de la llegada no cuenta como «donde la dejó»", () => {
  storage.clear();
  const arrivalAt = Date.now() - 10_000;
  savePageScroll(SERVICES, 800); // registro posterior al clic de «Volver»
  const plan = planBandArrivalScroll(
    SERVICES,
    { href: SERVICES, at: arrivalAt },
    Date.now(),
  );
  assert.equal(plan?.kind, "top");
});

ok("cada llegada se aplica una sola vez (remontajes entre árboles)", () => {
  storage.clear();
  savePageScroll(SERVICES, 1400);
  const arrival = { href: SERVICES, at: Date.now() };
  const first = planBandArrivalScroll(SERVICES, arrival, Date.now());
  assert.equal(first?.kind, "restore");
  markBandArrivalScrollApplied(arrival.at);
  assert.equal(planBandArrivalScroll(SERVICES, arrival, Date.now()), null);
});

console.log(`\n${checks}/13 comprobaciones superadas`);
