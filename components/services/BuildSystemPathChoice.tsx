import Link from "next/link";
import { ArrowRight, Compass, PackageSearch, TriangleAlert } from "lucide-react";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";

/**
 * Las DOS vías de «Arma tu sistema» (Jose, 2026-12-16 21:48 y
 * corrección de jerarquía de las 21:54): la PROMINENTE es el
 * asistente guiado, porque el 90% del público no conoce las
 * referencias y no debe entrar por impulso a la vía de expertos.
 * La vía por referencias queda como tarjeta secundaria blanca, con
 * su condición bien visible en la franja dorada de la marca:
 * «Solo si conoces las referencias de los equipos que deseas».
 * Paleta: solo los tokens vigentes del sitio (primary #357fd2,
 * dorado secondary/accent, foreground, muted, border).
 */
export function BuildSystemPathChoice() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {/* Vía principal: el asistente guiado (está en esta misma página). */}
      <div className="flex flex-col rounded-2xl bg-primary p-5 text-primary-foreground shadow-soft sm:p-6">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/30">
            <Compass className="h-5 w-5" strokeWidth={2} aria-hidden />
          </span>
          <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ring-1 ring-white/25">
            <LocalizedText
              es="Recomendado si no conoces los modelos"
              en="Recommended if you don't know the models"
            />
          </span>
        </div>
        <h2
          className={cn(
            inter.className,
            "mt-3 text-xl font-bold leading-snug sm:text-2xl",
          )}
        >
          <LocalizedText es="No sé qué necesito" en="I don't know what I need" />
        </h2>
        <p className="mt-1.5 flex-1 text-sm leading-relaxed text-primary-foreground/85">
          <LocalizedText
            es="Cuéntanos qué quieres proteger y el asistente te guía paso a paso. Sin saber referencias ni modelos: nosotros preparamos tu estimado gratis."
            en="Tell us what you want to protect and the assistant guides you step by step. No references or models needed: we prepare your free estimate."
          />
        </p>
        <a
          href="#asistente-guiado"
          className="mt-4 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-primary transition hover:bg-white/90"
        >
          <LocalizedText
            es="Empezar el asistente guiado"
            en="Start the guided assistant"
          />
          <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden />
        </a>
      </div>

      {/* Vía secundaria: por referencias, solo para quien las conoce. */}
      <div className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
            <PackageSearch className="h-5 w-5" strokeWidth={2} aria-hidden />
          </span>
          <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            <LocalizedText
              es="Solo para quien conoce los equipos"
              en="Only for those who know the equipment"
            />
          </span>
        </div>
        <h2
          className={cn(
            inter.className,
            "mt-3 text-xl font-bold leading-snug text-foreground sm:text-2xl",
          )}
        >
          <LocalizedText es="Ya sé lo que necesito" en="I know what I need" />
        </h2>
        {/* La condición, obligatoria y bien visible (Jose, 2026-12-16
            21:54), en la franja dorada de la marca: nada de colores
            ajenos a la paleta del sitio. */}
        <p className="mt-2.5 flex items-start gap-2 rounded-xl border border-secondary/50 bg-accent px-3.5 py-2.5 text-sm font-bold leading-snug text-accent-foreground">
          <TriangleAlert
            className="mt-0.5 h-4 w-4 shrink-0"
            strokeWidth={2.5}
            aria-hidden
          />
          <LocalizedText
            es="Solo si conoces las referencias de los equipos que deseas"
            en="Only if you know the model references of the equipment you want"
          />
        </p>
        <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
          <LocalizedText
            es="Buscas por modelo, ves el precio en vivo y armas tu lista. Solo queda pendiente el costo de instalación."
            en="Search by model, see the live price and build your list. Only the installation cost remains pending."
          />
        </p>
        <Link
          href="/services/arma-tu-sistema/ya-se-lo-que-necesito"
          className="mt-4 inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-primary bg-white px-5 text-sm font-bold text-primary transition hover:bg-primary/[0.06]"
        >
          <LocalizedText es="Armar por referencias" en="Build by references" />
          <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden />
        </Link>
      </div>
    </div>
  );
}
