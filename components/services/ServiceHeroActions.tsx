import { LocalizedText } from "@/components/i18n/LocalizedText";
import { buttonVariants } from "@/components/ui/button-variants";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import { CalendarCheck, Wand2 } from "lucide-react";
import Link from "next/link";

/**
 * Acciones inmediatas junto a la foto principal de cada servicio
 * (orden de ubicación de Jose, 2026-12-16): la entrada a «Arma tu
 * sistema» quedaba muy al fondo de la página; aquí el cliente la ve
 * sin hacer scroll, junto a la foto, con el atajo al estimado gratis
 * de la misma página (ancla #estimado del ServiceEstimateForm).
 */
export function ServiceHeroActions({
  className,
  wizardHref = "/services/arma-tu-sistema",
}: {
  className?: string;
  /**
   * Destino de «Arma tu sistema»: desde la página de un servicio
   * lleva el sistema preseleccionado en la URL (`wizardHrefForSlug`
   * en service-lead); sin prop, la entrada general.
   */
  wizardHref?: string;
}) {
  return (
    <section
      aria-label="Acciones rápidas del servicio"
      className={cn("w-full px-4 pt-4 sm:px-6 lg:px-0", className)}
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          href={wizardHref}
          className={cn(
            buttonVariants({ size: "lg" }),
            inter.className,
            "inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-[15px] font-semibold text-primary-foreground shadow-soft transition hover:bg-primary/85 sm:flex-none sm:px-8",
          )}
        >
          <Wand2 className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
          <LocalizedText es="Arma tu sistema" en="Build your system" />
        </Link>
        <a
          href="#estimado"
          className={cn(
            buttonVariants({ variant: "outline", size: "lg" }),
            inter.className,
            "inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border-primary/40 bg-white px-6 text-[15px] font-semibold text-primary transition hover:border-primary hover:bg-primary/[0.05] sm:flex-none sm:px-8",
          )}
        >
          <CalendarCheck
            className="h-5 w-5 shrink-0"
            strokeWidth={2}
            aria-hidden
          />
          <LocalizedText
            es="Pedir estimado gratis"
            en="Request a free estimate"
          />
        </a>
      </div>
    </section>
  );
}
