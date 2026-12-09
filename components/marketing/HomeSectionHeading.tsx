import { inter } from "@/lib/fonts/inter";
import { Poppins } from "next/font/google";
import { cn } from "@/utils/cn";
import type { ReactNode } from "react";

type HomeSectionHeadingProps = {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  align?: "left" | "center";
  /**
   * Nivel del encabezado. Por defecto h2 (secciones dentro de una
   * página); las páginas cuyo título principal es este bloque (marca,
   * categoría, servicios, contacto) pasan "h1" para tener un H1 real en
   * el HTML servido (auditoría SEO 2026-12-09).
   */
  headingLevel?: "h1" | "h2";
  className?: string;
  /** Clases extra para el título (p. ej. tamaño expresivo en home) */
  titleClassName?: string;
  /** Clases extra para la descripción. */
  descriptionClassName?: string;
};

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["600"],
  display: "swap",
});

export function HomeSectionHeading({
  eyebrow,
  title,
  description,
  align = "center",
  headingLevel = "h2",
  className,
  titleClassName,
  descriptionClassName,
}: HomeSectionHeadingProps) {
  const HeadingTag = headingLevel;
  return (
    <div
      className={cn(
        inter.className,
        align === "center" && "mx-auto max-w-2xl text-center",
        align === "left" && "max-w-2xl",
        className,
      )}
    >
      {eyebrow ? (
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-secondary sm:text-sm">
          {eyebrow}
        </p>
      ) : null}
      <HeadingTag
        className={cn(
          poppins.className,
          "text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl sm:leading-tight",
          eyebrow && "mt-3",
          !eyebrow && "mt-0",
          titleClassName,
        )}
      >
        {title}
      </HeadingTag>
      {description ? (
        <p
          className={cn(
            "mt-3 text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base",
            descriptionClassName,
          )}
        >
          {description}
        </p>
      ) : null}
    </div>
  );
}
