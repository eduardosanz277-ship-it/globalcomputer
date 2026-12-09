/**
 * Inyecta un bloque de datos estructurados JSON-LD en el HTML servido.
 * El contenido debe venir de datos reales ya cargados por la página.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}
