import { LocalizedText } from "@/components/i18n/LocalizedText";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import Image from "next/image";

type Props = {
  imageUrl: string | null;
  serviceName: string;
  serviceNameEn?: string | null;
  className?: string;
};

/**
 * Foto principal compuesta del servicio dentro de su propia página
 * (fase de mejora de Servicios, 2026-12-16). Es la misma foto que la
 * tarjeta de la lista /services: la imagen marcada como principal en
 * `service_images`. Antes solo vivía en la tarjeta y en el Open Graph;
 * Jose la echó de menos dentro de la página del servicio.
 */
export function ServiceMainPhoto({
  imageUrl,
  serviceName,
  serviceNameEn,
  className,
}: Props) {
  if (!imageUrl) return null;
  const displayName = serviceNameEn?.trim() || serviceName;

  return (
    <section
      aria-label={displayName}
      className={cn("w-full px-4 pt-6 sm:px-6 lg:px-0 lg:pt-8", className)}
    >
      <figure className="relative overflow-hidden rounded-2xl shadow-soft-lg ring-1 ring-black/5">
        <div className="relative aspect-[4/3] w-full sm:aspect-[16/8]">
          <Image
            src={imageUrl}
            alt={displayName}
            fill
            sizes="(min-width: 1024px) 1200px, 100vw"
            className="object-cover"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/45 to-transparent"
          />
          <figcaption
            className={cn(
              inter.className,
              "absolute bottom-3 left-4 text-sm font-semibold text-white drop-shadow sm:bottom-4 sm:left-5 sm:text-base",
            )}
          >
            <LocalizedText es={serviceName} en={serviceNameEn} />
          </figcaption>
        </div>
      </figure>
    </section>
  );
}
