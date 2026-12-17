/**
 * Prueba de regresión de la UNICIDAD de la banda global «Volver»
 * (`StorefrontGlobalBackLink`), por los reportes de Jose del 2026-12-16
 * (19:12 en su teléfono y 20:13 en escritorio, esta última tras un
 * envío con éxito en «Arma tu sistema» y aun después de recargar): la
 * banda azul salía DUPLICADA «a veces».
 *
 * Causa raíz: los dos árboles raíz ((main) y (pub)) cargan el
 * componente desde paquetes JS separados; la primera guarda (commit
 * 3ff6278) registraba las instancias en el estado del módulo, y cada
 * copia del módulo tiene el suyo, así que dos instancias conviviendo en
 * el mismo documento se creían ambas «la primera» y pintaban las dos.
 * La prueba de entonces montó dos raíces con UNA copia del módulo y por
 * eso pasó sin cazar el fallo. Esta prueba compila el componente real
 * DOS veces y carga cada copia como un módulo independiente (solo
 * comparten el documento y `window`, como en producción), y añade el
 * caso de la banda huérfana (HTML de un árbol que React ya no gobierna)
 * y el de la dueña que muere sin liberar (su elemento sale del DOM sin
 * desmontarse su instancia).
 *
 * Ejecutar: node scripts/test-global-back-band-uniqueness.mjs
 * (jsdom y react se toman de /tmp/backband-test, como en
 * test-build-system-wizard-history.ts; no son dependencias de la app.)
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "backband-uniq-"));
const stubsDir = path.join(work, "stubs");
fs.mkdirSync(stubsDir, { recursive: true });

const STUBS = {
  "@/components/i18n/I18nProvider": [
    "i18n.js",
    'exports.useI18n = () => ({ t: (key) => (key === "storefront.productDetail.back" ? "Volver" : key) });\n',
  ],
  "@/lib/history-trail": [
    "history-trail.js",
    "exports.recordBackStepArrival = () => {};\n",
  ],
  "@/lib/wizard-step-history": [
    "wizard-step-history.js",
    "exports.consumeWizardStepBack = () => false;\n",
  ],
  "@/lib/storefront-product-nav": [
    "product-nav.js",
    'exports.canGoBackInternally = () => false;\nexports.scrollStorefrontToPageTop = () => {};\nexports.resolveHistoryBackTarget = () => null;\nexports.storefrontLogicalParentHref = () => "/services";\n',
  ],
  "@/utils/cn": [
    "cn.js",
    'exports.cn = (...parts) => parts.filter(Boolean).join(" ");\n',
  ],
  "lucide-react": ["lucide.js", "exports.ArrowLeft = () => null;\n"],
  "next/link": [
    "next-link.js",
    'const React = require("react");\nfunction Link({ href, children, ...rest }) { return React.createElement("a", { href, ...rest }, children); }\nmodule.exports = Link;\nmodule.exports.default = Link;\n',
  ],
  "next/navigation": [
    "next-navigation.js",
    'exports.usePathname = () => "/services/arma-tu-sistema";\nexports.useRouter = () => ({ back() {}, push() {} });\n',
  ],
};
for (const [file, content] of Object.values(STUBS)) {
  fs.writeFileSync(path.join(stubsDir, file), content);
}

/* Compila el componente real dos veces, en dos carpetas: cada copia se
 * carga después como un módulo independiente de la otra. */
const tscBin = path.join(repoRoot, "node_modules", ".bin", "tsc");
for (const copy of ["copyA", "copyB"]) {
  try {
    execFileSync(
      tscBin,
      [
        path.join(repoRoot, "components/store/StorefrontGlobalBackLink.tsx"),
        "--outDir",
        path.join(work, copy),
        "--module",
        "commonjs",
        "--target",
        "es2021",
        "--jsx",
        "react-jsx",
        "--esModuleInterop",
        "--skipLibCheck",
        "--moduleResolution",
        "bundler",
        "--noEmitOnError",
        "false",
      ],
      { stdio: "pipe" },
    );
  } catch {
    /* tsc emite aunque reporte tipos de los imports reales; basta el JS */
  }
  assert.ok(
    fs.existsSync(path.join(work, copy, "StorefrontGlobalBackLink.js")),
    `sin salida compilada para ${copy}`,
  );
}

const requireTest = createRequire("/tmp/backband-test/package.json");
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, request)) {
    return path.join(stubsDir, STUBS[request][0]);
  }
  try {
    return origResolve.call(this, request, ...rest);
  } catch {
    /* react y compañía viven en el entorno de /tmp/backband-test */
    return requireTest.resolve(request);
  }
};
const { JSDOM } = requireTest("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://www.globalcomputersusa.com/services/arma-tu-sistema",
});
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.Node = dom.window.Node;
global.MutationObserver = dom.window.MutationObserver;
global.Event = dom.window.Event;
global.getComputedStyle = dom.window.getComputedStyle;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = requireTest("react");
const { act } = React;
const { createRoot } = requireTest("react-dom/client");
const requireCopy = createRequire(path.join(work, "test.cjs"));
const copyA = requireCopy(path.join(work, "copyA", "StorefrontGlobalBackLink.js"));
const copyB = requireCopy(path.join(work, "copyB", "StorefrontGlobalBackLink.js"));

const countBands = () =>
  document.querySelectorAll("[data-gc-global-back-band]").length;

let checks = 0;
const check = (label, actual, expected) => {
  checks += 1;
  assert.equal(actual, expected, `${label}: ${actual} != ${expected}`);
  console.log(`  ok ${checks} - ${label}: ${actual}`);
};

async function main() {
  /* Escenario 1: una instancia de cada árbol conviviendo. */
  const containerA = document.createElement("div");
  const containerB = document.createElement("div");
  document.body.appendChild(containerA);
  document.body.appendChild(containerB);
  const rootA = createRoot(containerA);
  const rootB = createRoot(containerB);

  await act(async () => {
    rootA.render(React.createElement(copyA.StorefrontGlobalBackLink));
  });
  check("solo árbol A montado -> bandas", countBands(), 1);

  await act(async () => {
    rootB.render(React.createElement(copyB.StorefrontGlobalBackLink));
  });
  check("árboles A y B conviviendo -> bandas", countBands(), 1);

  await act(async () => {
    rootA.unmount();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  check("A desmontado, B toma el relevo (nunca cero)", countBands(), 1);
  const surviving = document.querySelector("[data-gc-global-back-band]");
  check(
    "la banda superviviente es la de B",
    surviving && containerB.contains(surviving) ? 1 : 0,
    1,
  );

  await act(async () => {
    rootB.unmount();
  });
  check("todo desmontado -> bandas", countBands(), 0);

  /* Escenario 2: banda huérfana en el DOM + instancia nueva. */
  const orphan = document.createElement("div");
  orphan.setAttribute("data-gc-global-back-band", "");
  orphan.textContent = "Volver (huérfana)";
  document.body.appendChild(orphan);
  const containerC = document.createElement("div");
  document.body.appendChild(containerC);
  const rootC = createRoot(containerC);
  await act(async () => {
    rootC.render(React.createElement(copyA.StorefrontGlobalBackLink));
  });
  check("banda huérfana + instancia nueva -> bandas", countBands(), 1);
  check(
    "la visible es la huérfana (la nueva no pintó)",
    document.querySelector("[data-gc-global-back-band]") === orphan ? 1 : 0,
    1,
  );
  orphan.remove();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  check("huérfana retirada -> la instancia viva pinta", countBands(), 1);
  await act(async () => {
    rootC.unmount();
  });
  check("limpieza escenario 2 -> bandas", countBands(), 0);

  /* Escenario 3: la dueña muere sin liberar (su elemento sale del DOM
   * sin desmontarse su instancia). Borrar a mano un nodo que React
   * gobierna hace que la antigua dueña lance NotFoundError al retirar
   * su nodo ya borrado: artefacto del borrado manual, no del arbitraje;
   * lo que se verifica es el estado final del DOM. */
  const containerE = document.createElement("div");
  const containerF = document.createElement("div");
  document.body.appendChild(containerE);
  document.body.appendChild(containerF);
  const rootE = createRoot(containerE);
  const rootF = createRoot(containerF);
  await act(async () => {
    rootE.render(React.createElement(copyA.StorefrontGlobalBackLink));
    rootF.render(React.createElement(copyB.StorefrontGlobalBackLink));
  });
  check("escenario 3: dos copias a la vez -> bandas", countBands(), 1);
  document.querySelector("[data-gc-global-back-band]").remove();
  check("elemento de la dueña borrado a mano -> bandas", countBands(), 0);
  try {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
  } catch {
    /* artefacto descrito arriba */
  }
  check("tras la gracia, la espera toma el relevo", countBands(), 1);
  try {
    await act(async () => {
      rootE.unmount();
      rootF.unmount();
    });
  } catch {
    /* la raíz de la dueña muerta puede quedar rota por el borrado manual */
  }
  check("limpieza escenario 3 -> bandas", countBands(), 0);

  console.log(`PRUEBA SUPERADA (${checks} comprobaciones)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
