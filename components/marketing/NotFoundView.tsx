import Link from "next/link";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/utils/cn";

/**
 * Página 404 con marca (menor de la auditoría 2026-12-13): la de
 * fábrica de Next («404: This page could not be found») dejaba al
 * cliente sin encabezado, sin pie y sin camino de vuelta. Esta
 * vista se monta dentro del layout de cada árbol (que ya trae
 * header y footer), con el nombre de la tienda, una explicación
 * breve en ES/EN y dos salidas: la home y el catálogo.
 */
export function NotFoundView() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center px-4 py-16 text-center sm:px-6 sm:py-24">
      <p className="font-display text-sm font-semibold uppercase tracking-[0.22em] text-primary">
        Global Computers USA
      </p>
      <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
        404
      </h1>
      <p className="mt-4 text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
        <LocalizedText
          es="La página que buscas no existe o se movió. Puede que el producto ya no esté disponible o que el enlace tenga un error."
          en="The page you are looking for does not exist or has moved. The product may no longer be available, or the link may have a typo."
        />
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link
          href="/products"
          className={cn(buttonVariants({ size: "lg" }), "rounded-xl px-6 font-semibold")}
        >
          <LocalizedText es="Ver el catálogo" en="Browse the catalog" />
        </Link>
        <Link
          href="/"
          className={cn(
            buttonVariants({ variant: "outline", size: "lg" }),
            "rounded-xl px-6 font-semibold",
          )}
        >
          <LocalizedText es="Ir a la home" en="Go to the home page" />
        </Link>
      </div>
      <p className="mt-10 text-sm text-muted-foreground">
        <LocalizedText
          es="¿Necesitas ayuda? Llámanos al (786) 395-1076, de lunes a viernes de 8 AM a 5 PM."
          en="Need help? Call us at (786) 395-1076, Monday to Friday, 8 AM to 5 PM."
        />
      </p>
    </div>
  );
}
