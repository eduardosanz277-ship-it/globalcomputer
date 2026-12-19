/* Pruebas de la tarifa calculada CAME (callback de carrier service). */
const path = require("path");
const jiti = require("./node_modules/.pnpm/jiti@1.21.7/node_modules/jiti/lib/index.js")(__filename, {
  alias: { "@/": path.join(__dirname) + "/" },
});
const { computeCameCarrierTotalCents } = jiti("./modules/shipping/came-carrier-rates.ts");

let pass = 0, fail = 0;
function eq(label, got, want) {
  const ok = got === want;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}: ${got} (esperado ${want})`);
  ok ? pass++ : fail++;
}
const it = (qty, priceCents) => ({ quantity: qty, price: priceCents, requires_shipping: true });

// Paquetería: price en centavos
eq("repuesto $180 -> $18.00", computeCameCarrierTotalCents("paqueteria", [it(1, 18000)]), 1800);
eq("paqueteria minimo $14.99", computeCameCarrierTotalCents("paqueteria", [it(1, 5000)]), 1499);
eq("paqueteria $1500 -> $150", computeCameCarrierTotalCents("paqueteria", [it(1, 150000)]), 15000);
eq("paqueteria 2 lineas $100+$80", computeCameCarrierTotalCents("paqueteria", [it(1, 10000), it(1, 8000)]), 1800);
eq("paqueteria qty 3 x $60", computeCameCarrierTotalCents("paqueteria", [it(3, 6000)]), 1800);

// Flete por unidad con 15% desde la 2ª
eq("1 motor", computeCameCarrierTotalCents("motores", [it(1, 57840)]), 6900);
eq("2 motores", computeCameCarrierTotalCents("motores", [it(2, 57840)]), 12765);
eq("2 motores en 2 lineas", computeCameCarrierTotalCents("motores", [it(1, 57840), it(1, 56040)]), 12765);
eq("1 barrera", computeCameCarrierTotalCents("barreras", [it(1, 103152)]), 29900);
eq("2 barreras", computeCameCarrierTotalCents("barreras", [it(2, 103152)]), 55315);
eq("2 torniquetes dobles", computeCameCarrierTotalCents("torniquete_doble", [it(2, 3198196)]), 147815);
eq("3 torniquetes dobles", computeCameCarrierTotalCents("torniquete_doble", [it(3, 3198196)]), 215730);
eq("2 cintura", computeCameCarrierTotalCents("torniquete_cintura", [it(2, 50000)]), 36815);
eq("sin items", computeCameCarrierTotalCents("motores", []), null);
eq("no despachable", computeCameCarrierTotalCents("motores", [{ quantity: 1, price: 100, requires_shipping: false }]), null);

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
