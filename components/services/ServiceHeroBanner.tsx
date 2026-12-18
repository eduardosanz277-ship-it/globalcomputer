import { LocalizedText } from "@/components/i18n/LocalizedText";
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import type { MarketingBreadcrumbItem } from "@/components/marketing/MarketingBreadcrumb";
import { ServiceHeroMobileImage } from "@/components/services/ServiceHeroMobileImage";
import { resolveServiceHeroContent } from "@/components/services/service-hero-banners";
import { buttonVariants } from "@/components/ui/button-variants";
import { inter } from "@/lib/fonts/inter";
import { Wand2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { cn } from "@/utils/cn";

type TextAlign = "left" | "center" | "right";

type Props = {
  serviceName: string;
  serviceNameEn: string | null;
  shortDescription?: string | null;
  shortDescriptionEn?: string | null;
  textAlign?: TextAlign | null;
  bannerMobileUrl?: string | null;
  bannerTabletUrl?: string | null;
  bannerDesktopUrl?: string | null;
  breadcrumbItems: MarketingBreadcrumbItem[];
  breadcrumbClassName?: string;
  className?: string;
  /**
   * Destino del botón «Arma tu sistema»: desde la página de un
   * servicio lleva el sistema preseleccionado en la URL
   * (`wizardHrefForSlug` en service-lead); sin prop, la entrada
   * general sin preselección.
   */
  wizardHref?: string;
  /** Ver `darkPhoto` en HeroOverlayProps. */
  darkPhoto?: boolean;
};

type HeroOverlayProps = {
  breadcrumbItems: MarketingBreadcrumbItem[];
  breadcrumbClassName?: string;
  serviceName: string;
  serviceNameEn: string | null;
  summaryEs: string;
  summaryEn: string;
  /** Espacio superior dentro del área de contenido (bajo el breadcrumb). */
  contentOffsetClass: string;
  usingDefaults?: boolean;
  textAlign: TextAlign;
  /**
   * El banner renderiza el overlay dos veces (móvil y escritorio) y el
   * HTML servido traía dos <h1> idénticos (SEO ronda 2, 2026-12-10).
   * Solo la primera instancia usa <h1>; la otra usa <p> con las mismas
   * clases, sin cambio visual.
   */
  headingTag?: "h1" | "p";
  /**
   * La instancia de escritorio usa una estructura distinta: fila sin
   * wrap con título + botón «Arma tu sistema» en LA MISMA línea y el
   * subtítulo como bloque debajo (corrección de Jose, 2026-12-16: el
   * botón va AL LADO del título, no debajo). La de móvil mantiene el
   * orden título → subtítulo → botón.
   */
  variant?: "mobile" | "desktop";
  /** Ver `wizardHref` en Props. */
  wizardHref?: string;
  /**
   * Foto de fondo OSCURA y cargada (UI ronda 20, 2026-12-18): el texto
   * oscuro estándar (#383a3e) queda ilegible sobre ella. Con esta marca
   * el overlay pasa a texto blanco sobre un velo oscuro degradado, para
   * que título, subtítulo y migas se lean sobre cualquier zona de la
   * foto. Hoy solo la usa Sistemas de Audio (sofá azul oscuro con
   * altavoces blancos cruzando el subtítulo).
   */
  darkPhoto?: boolean;
};

function resolveTextAlign(value?: TextAlign | null): TextAlign {
  if (value === "center" || value === "right") return value;
  return "left";
}

function textBlockAlignClass(align: TextAlign): string {
  // En móvil el título y el resumen siempre van centrados.
  if (align === "center") {
    return "mx-auto max-w-none text-center md:max-w-[70%] lg:max-w-[60%]";
  }
  if (align === "right") {
    return "mx-auto max-w-none text-center md:ml-auto md:mr-0 md:max-w-[50%] md:text-right lg:max-w-[45%]";
  }
  return "mx-auto max-w-none text-center md:mx-0 md:max-w-[50%] md:text-left lg:max-w-[45%]";
}

/**
 * Justificación de la fila título + botón «Arma tu sistema» (orden de
 * Jose, 2026-12-16: el botón va AL LADO del título de cada servicio):
 * acompaña a la alineación del bloque de texto; en móvil todo centrado.
 */
function titleRowJustifyClass(align: TextAlign): string {
  if (align === "center") return "justify-center";
  if (align === "right") return "justify-center md:justify-end";
  return "justify-center md:justify-start";
}

function HeroBannerOverlay({
  breadcrumbItems,
  breadcrumbClassName,
  serviceName,
  serviceNameEn,
  summaryEs,
  summaryEn,
  contentOffsetClass,
  usingDefaults = false,
  textAlign,
  headingTag = "h1",
  variant = "mobile",
  wizardHref = "/services/arma-tu-sistema",
  darkPhoto = false,
}: HeroOverlayProps) {
  const useSoftHeroText = usingDefaults || textAlign === "center";
  const HeadingTag = headingTag;

  return (
    <div className="absolute inset-0 z-10 flex flex-col">
      <div className="shrink-0">
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 md:pt-6 md:pb-4 lg:px-8">
          <MarketingBreadcrumb
            className={cn(
              breadcrumbClassName,
              useSoftHeroText && !darkPhoto && "text-[#383a3e]",
              darkPhoto && "text-white [&_a:hover]:text-white",
            )}
            items={breadcrumbItems}
          />
        </div>
      </div>
      <div
        className={cn("pointer-events-none min-h-0 flex-1", contentOffsetClass)}
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          {variant === "desktop" ? (
            <div className={cn("w-full", textBlockAlignClass(textAlign))}>
              {/*
                ESCRITORIO — fila ÚNICA sin wrap (corrección de Jose,
                2026-12-16): el H1 y el botón «Arma tu sistema» comparten
                LA MISMA línea, botón inmediatamente a la derecha del
                título. El H1 lleva min-w-0 (puede encoger y usar el
                espacio restante si el título es largo) y el botón
                shrink-0, así nada puede empujar el botón a otra línea.
                El subtítulo NO vive en esta fila: es un bloque hermano
                debajo, ocupando su propia línea. El contenedor del
                overlay es pointer-events-none, por eso el enlace lleva
                pointer-events-auto.
              */}
              <div
                className={cn(
                  "flex flex-nowrap items-center gap-x-4",
                  titleRowJustifyClass(textAlign),
                )}
              >
                <HeadingTag
                  className={cn(
                    inter.className,
                    "min-w-0 text-[24px] font-bold leading-tight tracking-[0.006em] sm:text-[28px] lg:text-[35px] lg:leading-[2.5rem]",
                    darkPhoto ? "text-white" : useSoftHeroText ? "text-[#383a3e]" : "text-foreground",
                  )}
                >
                  <LocalizedText es={serviceName} en={serviceNameEn} />
                </HeadingTag>
                <Link
                  href={wizardHref}
                  className={cn(
                    buttonVariants({ size: "lg" }),
                    inter.className,
                    "pointer-events-auto inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-primary/85 lg:h-12 lg:px-6 lg:text-[15px]",
                  )}
                >
                  <Wand2
                    className="h-5 w-5 shrink-0"
                    strokeWidth={2}
                    aria-hidden
                  />
                  <LocalizedText es="Arma tu sistema" en="Build your system" />
                </Link>
              </div>
              {summaryEs || summaryEn ? (
                <p
                  className={cn(
                    inter.className,
                    "mt-3 w-full text-[15px] font-medium leading-relaxed sm:text-base lg:mt-3.5 lg:text-[1.2rem] lg:leading-[1.7rem]",
                    darkPhoto ? "text-white" : useSoftHeroText ? "text-[#383a3e]" : "text-foreground",
                  )}
                >
                  <LocalizedText es={summaryEs} en={summaryEn} />
                </p>
              ) : null}
            </div>
          ) : (
            <div
              className={cn(
                "flex w-full flex-wrap items-center gap-x-4 gap-y-3 lg:gap-y-3.5",
                textBlockAlignClass(textAlign),
                titleRowJustifyClass(textAlign),
              )}
            >
              <HeadingTag
                className={cn(
                  inter.className,
                  "order-1 text-[24px] font-bold leading-tight tracking-[0.006em] sm:text-[28px] lg:text-[35px] lg:leading-[2.5rem]",
                  darkPhoto ? "text-white" : useSoftHeroText ? "text-[#383a3e]" : "text-foreground",
                )}
              >
                <LocalizedText es={serviceName} en={serviceNameEn} />
              </HeadingTag>
              {/*
                MÓVIL — botón «Arma tu sistema» junto al título (orden de
                Jose, 2026-12-16): baja debajo del subtítulo (order-3),
                nunca encimado. Se suma a las demás entradas existentes
                (junto a la foto, barra fija, menú).
              */}
              <Link
                href={wizardHref}
                className={cn(
                  buttonVariants({ size: "lg" }),
                  inter.className,
                  "pointer-events-auto order-3 inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-primary/85 lg:h-12 lg:px-6 lg:text-[15px]",
                )}
              >
                <Wand2
                  className="h-5 w-5 shrink-0"
                  strokeWidth={2}
                  aria-hidden
                />
                <LocalizedText es="Arma tu sistema" en="Build your system" />
              </Link>
              {summaryEs || summaryEn ? (
                <p
                  className={cn(
                    inter.className,
                    "order-2 w-full text-[15px] font-medium leading-relaxed sm:text-base lg:text-[1.2rem] lg:leading-[1.7rem]",
                    darkPhoto ? "text-white" : useSoftHeroText ? "text-[#383a3e]" : "text-foreground",
                  )}
                >
                  <LocalizedText es={summaryEs} en={summaryEn} />
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ServiceHeroBanner({
  serviceName,
  serviceNameEn,
  shortDescription,
  shortDescriptionEn,
  textAlign,
  bannerMobileUrl,
  bannerTabletUrl,
  bannerDesktopUrl,
  breadcrumbItems,
  breadcrumbClassName,
  className,
  wizardHref,
  darkPhoto = false,
}: Props) {
  const content = resolveServiceHeroContent({
    mobileUrl: bannerMobileUrl,
    tabletUrl: bannerTabletUrl,
    desktopUrl: bannerDesktopUrl,
    shortDescription,
    shortDescriptionEn,
  });
  const resolvedAlign = resolveTextAlign(textAlign);

  return (
    <section
      className={cn(
        "relative w-full overflow-hidden bg-white max-md:border-b-0 md:border-b md:border-border/40 lg:border-b-0 lg:bg-background",
        className,
      )}
    >
      <div className="relative w-full md:hidden">
        <ServiceHeroMobileImage src={content.mobileSrc} />
        {darkPhoto ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-[5] bg-gradient-to-b from-black/70 via-black/45 to-black/10"
          />
        ) : null}
        <HeroBannerOverlay
          breadcrumbItems={breadcrumbItems}
          breadcrumbClassName={breadcrumbClassName}
          serviceName={serviceName}
          serviceNameEn={serviceNameEn}
          summaryEs={content.summaryEs}
          summaryEn={content.summaryEn}
          contentOffsetClass="pt-[1.5%]"
          usingDefaults={content.usingDefaults}
          textAlign={resolvedAlign}
          wizardHref={wizardHref}
          darkPhoto={darkPhoto}
        />
      </div>

      <div
        className={cn(
          "relative hidden w-full overflow-hidden md:block",
          "md:aspect-[2/1] lg:aspect-[1024/432] lg:min-h-[27rem]",
        )}
      >
        <Image
          src={content.tabletSrc}
          alt=""
          fill
          priority
          sizes="(min-width: 768px) and (max-width: 1023px) 100vw, 0px"
          className="object-cover object-[62%_center] lg:hidden"
          aria-hidden
        />
        <Image
          src={content.desktopSrc}
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) 100vw, 0px"
          className="hidden object-cover object-left lg:block"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] hidden h-14 bg-gradient-to-b from-transparent via-background/32 to-background lg:block"
          aria-hidden
        />
        {darkPhoto ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-[5] bg-gradient-to-r from-black/70 via-black/45 to-black/5"
          />
        ) : null}
        <HeroBannerOverlay
          breadcrumbItems={breadcrumbItems}
          breadcrumbClassName={breadcrumbClassName}
          serviceName={serviceName}
          serviceNameEn={serviceNameEn}
          summaryEs={content.summaryEs}
          summaryEn={content.summaryEn}
          darkPhoto={darkPhoto}
          contentOffsetClass={
            content.usingDefaults || resolvedAlign === "center"
              ? "pt-[1%] lg:pt-[1.5%]"
              : "pt-[3%] lg:pt-[4%]"
          }
          usingDefaults={content.usingDefaults}
          textAlign={resolvedAlign}
          headingTag="p"
          variant="desktop"
          wizardHref={wizardHref}
        />
      </div>
    </section>
  );
}
