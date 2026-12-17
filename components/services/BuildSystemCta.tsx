import { LocalizedText } from "@/components/i18n/LocalizedText";
import { buttonVariants } from "@/components/ui/button-variants";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import { ArrowRight, Wand2 } from "lucide-react";
import Link from "next/link";

/**
 * Banda de enlace al cotizador guiado «Arma tu sistema»
 * (/services/arma-tu-sistema), visible desde la lista de servicios y
 * desde cada página de servicio (fase de mejora de Servicios, 2026-12-16).
 */
export function BuildSystemCta({
  className,
  wizardHref = "/services/arma-tu-sistema",
}: {
  className?: string;
  /**
   * Destino del botón: desde la página de un servicio lleva el
   * sistema preseleccionado en la URL (`wizardHrefForSlug` en
   * service-lead); sin prop, la entrada general.
   */
  wizardHref?: string;
}) {
  return (
    <section
      className={cn(
        "border-t border-border/60 bg-primary/[0.05] py-12 sm:py-14",
        className,
      )}
    >
      <div className="mx-auto max-w-2xl px-4 text-center sm:px-6">
        <p className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-primary">
          <Wand2 className="h-3.5 w-3.5" aria-hidden />
          <LocalizedText es="Cotizador guiado" en="Guided builder" />
        </p>
        <h2
          className={cn(
            inter.className,
            "mt-4 text-[1.75rem] font-bold leading-tight text-foreground sm:text-[2rem]",
          )}
        >
          <LocalizedText
            es="Arma tu sistema en menos de un minuto"
            en="Build your system in under a minute"
          />
        </h2>
        <p
          className={cn(
            inter.className,
            "mt-3 text-[15px] text-muted-foreground sm:text-base",
          )}
        >
          <LocalizedText
            es="Responde unas preguntas rápidas y te preparamos un estimado en sitio gratis, con el sistema pensado para tu casa o tu negocio."
            en="Answer a few quick questions and we'll prepare a free on-site estimate, with a system designed for your home or business."
          />
        </p>
        <Link
          href={wizardHref}
          className={cn(
            buttonVariants({ size: "lg" }),
            inter.className,
            "mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-8 font-semibold text-primary-foreground transition-colors duration-200 hover:bg-primary/85",
          )}
        >
          <LocalizedText es="Empezar ahora" en="Start now" />
          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
        </Link>
      </div>
    </section>
  );
}
