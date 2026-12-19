/* Pruebas del motor CAME tras la corrección 2026-12-19 14:31:
   flete por unidad con 15% menos desde la 2ª unidad por grupo. */
const path = require("path");
const jiti = require("./node_modules/.pnpm/jiti@1.21.7/node_modules/jiti/lib/index.js")(__filename, {
  alias: { "@/": path.join(__dirname) + "/" },
});
const { computeCameShippingBase, cameFreightForGroup } = jiti(
  "./modules/shipping/shipping.calculator.ts",
);

let pass = 0, fail = 0;
function eq(label, got, want) {
  const ok = Math.abs(got - want) < 0.001;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}: ${got} (esperado ${want})`);
  ok ? pass++ : fail++;
}
const L = (sku, qty, price) => ({ brandSlug: "came", sku, quantity: qty, unitPrice: price, productName: sku, productId: sku });

// Por grupo (función pura)
eq("1 motor", cameFreightForGroup("motores", 1), 69);
eq("2 motores", cameFreightForGroup("motores", 2), 127.65);
eq("3 motores", cameFreightForGroup("motores", 3), 186.3);
eq("1 barrera", cameFreightForGroup("barreras", 1), 299);
eq("2 barreras", cameFreightForGroup("barreras", 2), 553.15);
eq("2 torniquetes dobles", cameFreightForGroup("torniquete_doble", 2), 1478.15);
eq("3 torniquetes dobles", cameFreightForGroup("torniquete_doble", 3), 2157.3);
eq("2 cintura", cameFreightForGroup("torniquete_cintura", 2), 368.15);
eq("2 sencillos", cameFreightForGroup("torniquete_sencillo", 2), 923.15);
eq("2 bolardos", cameFreightForGroup("bolardos", 2), 923.15);

// Base completa
eq("base 2 motores (dos lineas mismo grupo)", computeCameShippingBase([L("801MS-0270", 1, 578.4), L("801MS-0260", 1, 560.4)]), 127.65);
eq("base 2 motores (una linea x2)", computeCameShippingBase([L("801MS-0270", 2, 578.4)]), 127.65);
eq("base 1 motor + 1 barrera (grupos distintos, sin descuento)", computeCameShippingBase([L("801MS-0270", 1, 578.4), L("001G3750", 1, 1031.52)]), 368);
eq("base repuesto $180 paqueteria", computeCameShippingBase([L("001MF9111", 1, 180)]), 18);
eq("base paqueteria minimo", computeCameShippingBase([L("001MF9111", 1, 50)]), 14.99);
eq("base paqueteria $1500 sin tope", computeCameShippingBase([L("001MF9111", 1, 1500)]), 150);
eq("base motor + paqueteria", computeCameShippingBase([L("801MS-0270", 1, 578.4), L("001MF9111", 1, 180)]), 87);
eq("base 2 barreras + 1 motor", computeCameShippingBase([L("001G3750", 2, 1031.52), L("801MS-0270", 1, 578.4)]), 622.15);

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
