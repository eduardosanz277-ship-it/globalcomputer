import scenariosData from "@/lib/product-scenarios.json";

/**
 * Pase PRODUCTO POR PRODUCTO (orden de Jose, 2026-12-19 21:04): para
 * cada producto activo se razonó el escenario «este producto está en el
 * carrito» desde su propia ficha y su compatibilidad documentada, y el
 * resultado quedó guardado en `product-scenarios.json` (generado por
 * hidden_files/generar_escenarios.py). Orden por producto: expansión
 * (capacidad libre documentada), esencial (lo que el propio texto
 * declara no incluido) y documentados. Sin fundamento documentado, el
 * producto no tiene sugerencias de escenario. Esta capa manda sobre el
 * relleno genérico; el motor de cruce sigue vivo debajo de ella.
 *
 * Incluye el EMPAREJAMIENTO grabador<->cámara de Jose (2026-12-19 21:33,
 * misma marca estricta 21:36): DVR -> cámaras análogas de su marca hasta
 * su techo de MP documentado; NVR -> cámaras IP de su marca hasta su
 * máximo documentado (8 MP por defecto); e inversa cámara -> grabadores
 * de su marca que la aceptan. Límite: 8 sugerencias por producto.
 *
 * Incluye los ANFITRIONES INVERSOS de accesorios (Jose 2026-12-19
 * 21:54): un accesorio sugiere los productos para los que está
 * documentado (bases que lo cargan en product_accessories, o modelos
 * que su propia ficha declara compatibles), kind "host". Accesorio sin
 * anfitrión documentado: sin sugerencias.
 */
export type ScenarioSuggestionEntry = {
  id: string;
  kind: "expansion" | "esencial" | "documented" | "host";
  why: string;
};

type ScenarioFile = {
  escenarios: Record<
    string,
    { sku: string; clase: string; sugerencias: ScenarioSuggestionEntry[] }
  >;
};

const data = scenariosData as unknown as ScenarioFile;

export function getScenarioSuggestions(
  productId: string,
): ScenarioSuggestionEntry[] {
  return data.escenarios[productId]?.sugerencias ?? [];
}
