"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { AdvisorCallButton } from "@/components/marketing/AdvisorCallButton";
import {
  HERO_CYCLE_SLIDE_TRANSITION,
  HeroAjaxPulseVisual,
} from "@/components/marketing/HeroAjaxPulseVisual";
import type {
  HeroCategory,
  HeroContact,
} from "@/components/marketing/StoreHero";
import { buttonVariants } from "@/components/ui/button-variants";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import {
  ArrowRight,
  Headphones,
  PhoneCall,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { motion, useAnimation } from "motion/react";
import Link from "next/link";
import { useEffect, useRef } from "react";

const TRUST_PILLS = [
  { Icon: Truck, label: "Envíos a EE.UU", labelEn: "Shipping to the U.S." },
  { Icon: ShieldCheck, label: "Garantía real", labelEn: "Real warranty" },
  { Icon: Headphones, label: "Te ayudamos", labelEn: "We help you" },
] as const;

/**
 * HeroAjaxPulseVisual está pensado para una altura de 500px fija (todas sus medidas
 * internas — círculos, recorte de la foto — están calculadas en base a eso). Para mostrarlo
 * más chico en tablet/mobile, en vez de reescribir su geometría se envuelve en un wrapper de
 * HERO_VISUAL_DESIGN_HEIGHT con un `scale()` que lo reduce completo y proporcionalmente al
 * alto real deseado en cada breakpoint.
 */
const HERO_VISUAL_DESIGN_HEIGHT = 500;
const MOBILE_VISUAL_HEIGHT = 255;
const TABLET_VISUAL_HEIGHT = 330;

/** Debe coincidir en orden con IMAGES de HeroAjaxPulseVisual (ajax, cámaras, control, soporte). */
const HERO_CATEGORY_LABELS = [
  { es: "Alarmas de Seguridad", en: "Security Alarms" },
  { es: "Cámaras de Seguridad", en: "Security Cameras" },
  { es: "Control de Acceso", en: "Access Control" },
  { es: "Mantenimiento y Soporte", en: "Maintenance & Support" },
] as const;

/** Índice par → entra desde arriba hacia abajo y se retira hacia arriba. Índice impar → entra desde abajo hacia arriba y se retira hacia abajo. Se alternan en orden, igual que antes con solo 2 textos. */
function offscreenY(index: number) {
  return index % 2 === 0 ? "-100%" : "100%";
}

/** Cada mitad del cambio (salida y entrada) dura la mitad de la transición de la foto: encadenadas suman lo mismo y el texto nunca se desincroniza del ciclo visual. */
const LABEL_STEP_TRANSITION = {
  duration: HERO_CYCLE_SLIDE_TRANSITION.duration / 2,
  ease: HERO_CYCLE_SLIDE_TRANSITION.ease,
};

/**
 * Texto que rota en sincronía EXACTA con las fotos de HeroAjaxPulseVisual: no tiene timer
 * propio, sino que `onCycleStart` (pasado por HeroAjaxPulseVisual) dispara el swap en el
 * mismísimo instante en que la foto empieza a cambiar, así nunca pueden desincronizarse.
 *
 * El cambio es SECUENCIAL: primero sale por completo el texto actual y solo entonces entra
 * el siguiente. Antes salían y entraban a la vez y durante la rotación los dos textos se
 * veían solapados dentro de la ventanilla (queja de Jose, 2026-12-06); en secuencia, en
 * ningún instante hay dos textos visibles ni el entrante toca el titular.
 *
 * Cada texto tiene una dirección fija propia según su índice (ver `offscreenY`), no es un
 * carrusel genérico: siempre entra/sale por el mismo lado.
 */
function HeroRotatingCategoryLabel({
  t,
  triggerRef,
}: {
  t: (es: string, en?: string | null) => string;
  triggerRef: React.MutableRefObject<(() => void) | null>;
}) {
  const controls = [
    useAnimation(),
    useAnimation(),
    useAnimation(),
    useAnimation(),
  ];
  const currentIndexRef = useRef(0);
  const animatingRef = useRef(false);

  useEffect(() => {
    triggerRef.current = () => {
      // El ciclo visual dura mucho más (3s de espera + 1.4s de transición) que la
      // secuencia completa del texto (1.4s), así que nunca deberían pisarse dos disparos;
      // si uno llegara a mitad de secuencia se ignora para no dejar dos textos a medias.
      if (animatingRef.current) return;
      const current = currentIndexRef.current;
      const next = (current + 1) % HERO_CATEGORY_LABELS.length;
      currentIndexRef.current = next;
      animatingRef.current = true;
      void (async () => {
        await controls[current].start(
          { y: offscreenY(current), opacity: 0 },
          LABEL_STEP_TRANSITION,
        );
        controls[next].set({ y: offscreenY(next), opacity: 0 });
        await controls[next].start(
          { y: "0%", opacity: 1 },
          LABEL_STEP_TRANSITION,
        );
        animatingRef.current = false;
      })();
    };
    return () => {
      triggerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerRef, ...controls]);

  const texts = HERO_CATEGORY_LABELS.map((label) => t(label.es, label.en));

  return (
    <span className="relative inline-block h-[1.6em] overflow-hidden align-bottom">
      {/*
        Sizer invisible: los textos apilados en la misma celda de grid (no por cantidad de
        caracteres, que no refleja el ancho real con fuente proporcional) para que el
        contenedor tome el ancho del más ancho de verdad y nunca se corte una letra.
      */}
      <span className="invisible grid whitespace-nowrap [&>*]:col-start-1 [&>*]:row-start-1">
        {texts.map((text, i) => (
          <span key={i}>{text}</span>
        ))}
      </span>
      {texts.map((text, i) => (
        <motion.span
          key={i}
          className="absolute inset-x-0 top-0 whitespace-nowrap"
          style={
            i === 0 ? { y: "0%", opacity: 1 } : { y: offscreenY(i), opacity: 0 }
          }
          animate={controls[i]}
        >
          {text}
        </motion.span>
      ))}
    </span>
  );
}

export function StoreHeroBanner({
  categories,
  contact,
}: {
  categories: HeroCategory[];
  contact: HeroContact;
}) {
  const { locale } = useI18n();
  const t = (es: string, en?: string | null) =>
    locale === "en" ? en?.trim() || es : es;
  const labelTriggerRef = useRef<(() => void) | null>(null);

  return (
    <section
      className={cn(
        inter.className,
        // En móvil la etiqueta rotativa es la primera línea del héroe y el encabezado es
        // fijo (sticky): con el aire original (32px en total) bastaba desplazar la página
        // ~53px para que la etiqueta quedara entera detrás del encabezado y «desapareciera»
        // (queja de Jose, 2026-12-06, medido sobre sus capturas). Por eso en móvil el
        // padding superior de la sección sube a 72px (88px en total con el py-4 del
        // contenedor interno): la etiqueta queda completa y con aire tras cualquier
        // desplazamiento parcial razonable. Desde md se mantiene el aire original.
        "relative flex flex-col justify-center overflow-hidden bg-white pb-4 pt-[72px] md:min-h-[370px] md:pt-4 lg:min-h-[460px] min-[1101px]:pb-10 min-[1101px]:md:min-h-[390px] min-[1101px]:lg:min-h-[500px]",
      )}
    >
      <div className="relative z-20 mx-auto w-full max-w-7xl bg-transparent py-4 sm:py-5 md:px-8 md:py-4 min-[1101px]:py-5 min-[1101px]:sm:py-6 min-[1101px]:md:py-5">
        <div className="grid items-center gap-8 min-[1101px]:gap-10">
          <div className="text-left md:max-w-[48%] lg:max-w-[60%] xl:max-w-[56%]">
            <div className="px-4 sm:px-6 md:px-0">
              <p className="text-[15px] font-bold uppercase tracking-wider text-primary sm:text-base lg:text-lg">
                <HeroRotatingCategoryLabel t={t} triggerRef={labelTriggerRef} />
              </p>
              <h1 className="text-[1.9rem] font-bold leading-tight tracking-tight text-foreground sm:text-[2.35rem] md:text-[26px] lg:text-[48px]">
                {t(
                  "Tu seguridad, simple y clara",
                  "Your security, simple and clear",
                )}
              </h1>
              <p className="mx-auto mt-4 text-pretty text-[14px] font-medium text-muted-foreground sm:text-[15px] md:mx-0 md:text-[14px] lg:max-w-[78%] lg:text-[17px] min-[1180px]:max-w-none">
                {t(
                  "Cámaras, grabadoras y kits con precios claros, y equipos que te orientan.",
                  "Cameras, recorders, and kits with clear prices, and teams that guide you.",
                )}{" "}
                {t(
                  "Así debería ser comprar tecnología.",
                  "This is how buying technology should feel.",
                )}
              </p>
            </div>

            <div className="px-4 sm:px-6 md:px-0">
              <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center md:justify-start min-[1101px]:mt-7">
                <Link
                  href="/products"
                  className={cn(
                    buttonVariants({ size: "lg" }),
                    "h-10 w-full gap-2 rounded-full bg-primary px-8 font-semibold text-primary-foreground transition-colors duration-200 hover:bg-primary/85 sm:h-11 sm:w-auto",
                  )}
                >
                  {t("Comprar ahora", "Shop now")}
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
                </Link>
                <AdvisorCallButton
                  phoneTel={contact.phoneTel}
                  className={cn(
                    buttonVariants({ size: "lg", variant: "outline" }),
                    "h-10 w-full gap-2 rounded-full border-border bg-white px-5 font-semibold text-foreground transition hover:bg-muted/60 sm:h-11 sm:w-auto",
                  )}
                  ariaLabel={`${t("Hablar con un asesor", "Talk to an advisor")} (${contact.phoneDisplay})`}
                >
                  <PhoneCall
                    className="h-4 w-4 shrink-0 text-foreground"
                    aria-hidden
                  />
                  {t("Hablar con un asesor", "Talk to an advisor")}
                </AdvisorCallButton>
              </div>

              <ul className="mt-5 flex flex-wrap justify-start gap-2">
                {TRUST_PILLS.map(({ Icon, label, labelEn }) => (
                  <li
                    key={label}
                    className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3.5 py-2 text-[12.8px] font-medium text-foreground"
                  >
                    <Icon
                      className="h-4 w-4 shrink-0 text-primary"
                      aria-hidden
                    />
                    {t(label, labelEn)}
                  </li>
                ))}
              </ul>

              {/*
              Visual animado solo para mobile: aparece después de los CTAs y trust pills.
              HeroAjaxPulseVisual está pensado para 500px fijos; se reduce con scale()
              proporcional al alto deseado en móvil.
            */}
              <div
                className="relative ml-auto mr-0 mt-6 w-full md:hidden"
                style={{ height: MOBILE_VISUAL_HEIGHT }}
              >
                <div
                  className="absolute right-0 top-0"
                  style={{
                    height: HERO_VISUAL_DESIGN_HEIGHT,
                    transform: `scale(${MOBILE_VISUAL_HEIGHT / HERO_VISUAL_DESIGN_HEIGHT})`,
                    transformOrigin: "top right",
                  }}
                >
                  {/* Solo anima la instancia visible (ver HeroAjaxPulseVisual), así que cada una mueve el texto rotativo en su breakpoint. */}
                  <HeroAjaxPulseVisual
                    onCycleStart={() => labelTriggerRef.current?.()}
                  />
                </div>
              </div>

              {/*
                Solo en tablet (md) esta lista se sale del ancho de la columna (48% del
                grid) para ocupar el ancho completo — 100/48 ≈ 208.34%, ya que la columna
                está anclada a la izquierda (sin mx-auto), así crece hacia la derecha sin
                necesitar reposicionarse. En mobile y desktop (lg/xl) queda igual que antes.
              */}
              <div className="mt-7 md:w-[208.34%] lg:w-auto lg:pr-20 min-[1101px]:mt-9 xl:pr-28">
                <p className="text-[16px] font-bold uppercase tracking-wider text-foreground">
                  {t("Explorar por categorías", "Browse by category")}
                </p>
                <ul className="mt-3 flex flex-wrap justify-start gap-2">
                  {categories.map((c) => (
                    <li key={c.id}>
                      <Link
                        href={`/catalog/${c.slug}`}
                        prefetch={false}
                        aria-label={`${t("Ver productos en", "View products in")} ${t(c.name, c.nameEn)}`}
                        className="inline-flex items-center rounded-full border border-border bg-white px-4 py-2 text-xs font-medium text-foreground transition hover:border-primary/40 hover:bg-primary/5"
                      >
                        {t(c.name, c.nameEn)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/*
        Visual animado para tablet (md): mismo componente que desktop, reducido con scale()
        (ver comentario del bloque de mobile más arriba) para caber en TABLET_VISUAL_HEIGHT.
        Se sale del contenedor centrado para quedar pegado al borde derecho real de la
        ventana, igual que hacía antes la imagen fija hero_md.svg.
      */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-0 hidden md:block lg:hidden"
        style={{ height: TABLET_VISUAL_HEIGHT }}
      >
        <div
          className="absolute right-0 top-0"
          style={{
            height: HERO_VISUAL_DESIGN_HEIGHT,
            transform: `scale(${TABLET_VISUAL_HEIGHT / HERO_VISUAL_DESIGN_HEIGHT})`,
            transformOrigin: "top right",
          }}
        >
          {/* Igual que en mobile: dispara el texto rotativo solo mientras es la instancia visible. */}
          <HeroAjaxPulseVisual
            onCycleStart={() => labelTriggerRef.current?.()}
          />
        </div>
      </div>

      {/*
        Visual animado para desktop (lg): círculos que "respiran" (se achican y bajan cada
        5s, 1.2s de transición) igual que el prototipo de Figma "Desktop Ajax" ⇄
        "Desktop Camara" (node-id 323:1185 / 323:1723). Alto fijo, pegado arriba.
      */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-0 hidden lg:block min-[1101px]:h-[500px] max-[1100px]:h-[460px]">
        <div className="mx-auto flex h-full w-full max-w-7xl justify-end md:px-8">
          <div
            className="origin-top-right max-[1100px]:scale-[0.92] min-[1101px]:scale-100"
            style={{ height: HERO_VISUAL_DESIGN_HEIGHT }}
          >
            <HeroAjaxPulseVisual
              onCycleStart={() => labelTriggerRef.current?.()}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
