import { LocalizedText } from "@/components/i18n/LocalizedText";
import { HomeSectionHeading } from "@/components/marketing/HomeSectionHeading";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import {
  ClipboardCheck,
  FileText,
  Headset,
  ShieldCheck,
  Wrench,
  type LucideIcon,
} from "lucide-react";

type Step = {
  icon: LucideIcon;
  titleEs: string;
  titleEn: string;
  descEs: string;
  descEn: string;
};

/**
 * Proceso real del negocio (orden de Jose, fase de mejora de Servicios
 * 2026-12-16): estimado en sitio gratis → propuesta → instalación
 * profesional → garantía de instalación de 2 años en sistemas cableados
 * profesionales → monitoreo y soporte. Los textos viven en
 * `servicePage.process` de los locales; aquí solo va la estructura.
 */
const STEPS: Step[] = [
  {
    icon: ClipboardCheck,
    titleEs: "Estimado en sitio gratis",
    titleEn: "Free on-site estimate",
    descEs:
      "Visitamos tu casa o negocio, evaluamos los puntos de riesgo y escuchamos lo que necesitas. Sin costo y sin compromiso.",
    descEn:
      "We visit your home or business, assess the risk points and listen to what you need. Free and with no obligation.",
  },
  {
    icon: FileText,
    titleEs: "Propuesta clara",
    titleEn: "Clear proposal",
    descEs:
      "Recibes una propuesta con los equipos recomendados y el alcance de la instalación, con precios definidos antes de empezar.",
    descEn:
      "You receive a proposal with the recommended equipment and the installation scope, with prices set before we start.",
  },
  {
    icon: Wrench,
    titleEs: "Instalación profesional",
    titleEn: "Professional installation",
    descEs:
      "Técnicos propios instalan y configuran todo el sistema, lo dejan probado y te enseñan a usarlo desde tu teléfono.",
    descEn:
      "Our own technicians install and configure the whole system, test everything and show you how to use it from your phone.",
  },
  {
    icon: ShieldCheck,
    titleEs: "Garantía de 2 años",
    titleEn: "2-year warranty",
    descEs:
      "Toda instalación de sistemas profesionales cableados incluye 2 años de garantía de instalación.",
    descEn:
      "Every professional hardwired system installation includes a 2-year installation warranty.",
  },
  {
    icon: Headset,
    titleEs: "Monitoreo y soporte",
    titleEn: "Monitoring and support",
    descEs:
      "Con monitoreo profesional 24/7 y soporte local en Florida, tu sistema nunca queda solo.",
    descEn:
      "With 24/7 professional monitoring and local support in Florida, your system is never on its own.",
  },
];

export function ServiceProcessSection({ className }: { className?: string }) {
  return (
    <section
      aria-label="Cómo trabajamos"
      className={cn("w-full px-4 py-8 sm:px-6 lg:px-0 lg:py-10", className)}
    >
      <HomeSectionHeading
        className="max-w-none"
        align="left"
        eyebrow={
          <LocalizedText es="Así de fácil" en="It's that easy" />
        }
        title={<LocalizedText es="Cómo trabajamos" en="How we work" />}
        description={
          <LocalizedText
            es="De la primera visita a la protección activa: un proceso claro, sin sorpresas y con garantía por escrito."
            en="From the first visit to active protection: a clear process, with no surprises and a written warranty."
          />
        }
      />

      <ol className="mt-6 grid gap-4 sm:mt-8 sm:grid-cols-2 lg:grid-cols-5 lg:gap-3">
        {STEPS.map((step, index) => {
          const Icon = step.icon;
          return (
            <li
              key={step.titleEs}
              className="relative rounded-2xl border border-border/60 bg-card p-5 shadow-soft transition duration-300 hover:-translate-y-0.5 hover:shadow-soft-lg"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                  <Icon className="h-5 w-5" strokeWidth={2} aria-hidden />
                </span>
                <span
                  aria-hidden
                  className={cn(
                    inter.className,
                    "text-sm font-bold text-primary/50",
                  )}
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
              </div>
              <h3
                className={cn(
                  inter.className,
                  "mt-4 text-[15px] font-bold leading-snug text-foreground",
                )}
              >
                <LocalizedText es={step.titleEs} en={step.titleEn} />
              </h3>
              <p
                className={cn(
                  inter.className,
                  "mt-1.5 text-sm leading-relaxed text-muted-foreground",
                )}
              >
                <LocalizedText es={step.descEs} en={step.descEn} />
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
