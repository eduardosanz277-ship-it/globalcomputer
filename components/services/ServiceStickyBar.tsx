import { LocalizedText } from "@/components/i18n/LocalizedText";
import { buttonVariants } from "@/components/ui/button-variants";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import { CalendarCheck, Wand2 } from "lucide-react";
import Link from "next/link";

/**
 * Barra fija inferior de las páginas de servicio (orden de ubicación
 * de Jose, 2026-12-16): «Estimado gratis» y «Arma tu sistema» siempre
 * a la vista durante el scroll.
 *
 * Coordinación con los flotantes reales del sitio: el botón del chat
 * (StoreChatWidget) es `fixed bottom-5 right-5 z-[9000]` de 56×56, así
 * que la barra va en z-40 (debajo de él) y su contenido lleva un
 * margen derecho amplio para que ningún botón quede bajo el del chat.
 * El espaciador en flujo compensa la altura de la barra para que no
 * tape el contenido final de la página.
 */
export function ServiceStickyBar({
  wizardHref = "/services/arma-tu-sistema",
}: {
  /**
   * Destino de «Arma tu sistema»: desde la página de un servicio
   * lleva el sistema preseleccionado en la URL (`wizardHrefForSlug`
   * en service-lead); sin prop, la entrada general.
   */
  wizardHref?: string;
} = {}) {
  return (
    <>
      <div
        aria-hidden
        className="h-[76px]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      />
      <div
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-white/95 shadow-[0_-4px_24px_rgba(15,42,80,0.08)] backdrop-blur"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-3 pr-[5.75rem] sm:gap-3 sm:px-6 sm:pr-[6.5rem] lg:px-8">
          <a
            href="#estimado"
            className={cn(
              buttonVariants({ variant: "outline" }),
              inter.className,
              "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border-primary/40 bg-white px-4 text-sm font-semibold text-primary transition hover:border-primary hover:bg-primary/[0.05] sm:flex-none sm:px-6",
            )}
          >
            <CalendarCheck
              className="h-4 w-4 shrink-0"
              strokeWidth={2}
              aria-hidden
            />
            <LocalizedText es="Estimado gratis" en="Free estimate" />
          </a>
          <Link
            href={wizardHref}
            className={cn(
              buttonVariants(),
              inter.className,
              "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/85 sm:flex-none sm:px-6",
            )}
          >
            <Wand2 className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
            <LocalizedText es="Arma tu sistema" en="Build your system" />
          </Link>
        </div>
      </div>
    </>
  );
}
