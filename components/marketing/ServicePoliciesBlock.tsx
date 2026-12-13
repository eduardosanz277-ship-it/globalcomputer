import { LocalizedText } from "@/components/i18n/LocalizedText";

/**
 * Políticas comerciales fijadas por Jose (2026-12-12), publicadas en
 * las páginas de servicios (auditoría de usabilidad ronda 2,
 * 2026-12-13): monitoreo residencial y comercial, estimados
 * gratuitos en sitio, visitas normalmente al día siguiente,
 * garantía de instalación de 2 años en sistemas profesionales
 * cableados y solo labor cuando el cliente ya compró los equipos.
 * Los mismos hechos que responde el chat de la tienda.
 */
const POLICIES: Array<{ es: string; en: string }> = [
  {
    es: "Monitoreo de alarmas: residencial $36.80 al mes más impuestos y comercial $46.80 al mes más impuestos.",
    en: "Alarm monitoring: residential $36.80 per month plus tax and commercial $46.80 per month plus tax.",
  },
  {
    es: "Estimados en sitio gratuitos.",
    en: "Free on-site estimates.",
  },
  {
    es: "Las visitas y los estimados se agendan normalmente al día siguiente.",
    en: "Visits and estimates are normally scheduled for the next day.",
  },
  {
    es: "Garantía de instalación de 2 años en sistemas profesionales cableados.",
    en: "2-year installation warranty on professional wired systems.",
  },
  {
    es: "Si ya compraste los equipos en otro lugar, también hacemos solo la labor de instalación.",
    en: "If you already bought the equipment somewhere else, we also do the installation labor only.",
  },
];

export function ServicePoliciesBlock() {
  return (
    <section className="mx-auto w-full max-w-7xl px-4 pb-10 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-border bg-card/60 px-5 py-5 sm:px-6">
        <h2 className="text-lg font-semibold text-foreground">
          <LocalizedText
            es="Nuestras políticas de servicio"
            en="Our service policies"
          />
        </h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed text-foreground/75">
          {POLICIES.map((p) => (
            <li key={p.es}>
              <LocalizedText es={p.es} en={p.en} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
