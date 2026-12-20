import equipmentData from "@/lib/came-automation-equipment.json";

/**
 * Equipos de automatización CAME y repuestos de línea, por SKU
 * (orden permanente de Jose: la página de la marca CAME abre con
 * automatización — portones, barreras, torniquetes, bolardos — y los
 * repuestos van al final, porque los directivos de CAME la revisan).
 *
 * El tipo de marca NO basta para separar unos de otros: CAME
 * clasifica cada repuesto bajo la línea a la que pertenece (la junta
 * de cadena 009CGIU es tipo «portones»), y agrupando solo por tipo
 * la vitrina abría con repuestos en cuanto el orden era por precio
 * ascendente (ronda UX 59, 2026-12-19: 224 repuestos de línea dentro
 * del bloque de «automatización»). Los conjuntos salen de la
 * clasificación de envíos CAME verificada producto por producto
 * (grupos motores/barreras/torniquetes/bolardos = equipo;
 * paquetería = pieza suelta), generados por
 * `hidden_files/generar_came_automatizacion.py`; regenerar el JSON
 * cuando esa clasificación se refresque.
 *
 * - `CAME_AUTOMATION_EQUIPMENT_SKUS`: equipos de automatización.
 * - `CAME_LINE_SPARE_SKUS`: repuestos y accesorios con tipo de
 *   automatización; van al final con el resto de repuestos.
 * Un SKU nuevo aún no clasificado se ordena por su tipo, como antes:
 * si es de un tipo de automatización entra en el primer bloque hasta
 * que la regeneración lo reclasifique.
 */
export const CAME_AUTOMATION_EQUIPMENT_SKUS: ReadonlySet<string> = new Set(
  equipmentData.equipos,
);

export const CAME_LINE_SPARE_SKUS: ReadonlySet<string> = new Set(
  equipmentData.repuestos_de_linea,
);
