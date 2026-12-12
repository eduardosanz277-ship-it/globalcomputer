/**
 * Estrellas de valoración de Judge.me (promedio o nota de una reseña).
 * Presentacional puro: sirve en servidor y en cliente. El relleno es
 * proporcional al promedio (recorte por ancho) y el color es el azul de
 * la tienda (#357fd2, `text-primary`). No renderiza nada si el promedio
 * no es un número válido.
 */
import { Star } from "lucide-react";
import { cn } from "@/utils/cn";

export function JudgemeStars({
  average,
  size = 16,
  className,
  ariaLabel,
}: {
  average: number;
  size?: number;
  className?: string;
  ariaLabel?: string;
}) {
  if (!Number.isFinite(average) || average <= 0) return null;
  const clamped = Math.min(5, Math.max(0, average));
  const pct = (clamped / 5) * 100;
  const row = (filled: boolean) => (
    <span className="flex shrink-0 gap-[1px]" aria-hidden>
      {Array.from({ length: 5 }, (_, i) => (
        <Star
          key={i}
          style={{ width: size, height: size }}
          className={
            filled
              ? "fill-primary text-primary"
              : "fill-muted text-muted-foreground/40"
          }
          strokeWidth={1.5}
        />
      ))}
    </span>
  );
  return (
    <span
      className={cn("relative inline-flex align-middle", className)}
      role="img"
      aria-label={ariaLabel}
    >
      {row(false)}
      <span
        className="absolute inset-y-0 left-0 overflow-hidden"
        style={{ width: `${pct}%` }}
        aria-hidden
      >
        {row(true)}
      </span>
    </span>
  );
}
