"use client";

import { motion, useAnimation, useReducedMotion } from "motion/react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

/**
 * Animación del hero: las fotos rotan dentro del círculo con TRES estilos de cambio que
 * se alternan en orden en cada ciclo (pedido de Jose, 2026-12-16):
 *  0. DESLIZAMIENTO (el original): la foto actual sale deslizando hacia la derecha
 *     mientras la siguiente entra desde la derecha, sin dejar nunca espacio en blanco.
 *  1. FUNDIDO CON ESCALA SUAVE: la entrante aparece con fade desde una escala apenas
 *     mayor (1.045) mientras la saliente se desvanece encogiéndose un poco (0.97).
 *  2. ENTRADA ESCALONADA FLOTANTE: la composición entrante está partida en 3 bandas
 *     verticales de bordes suaves (public/images/hero/parts/, generadas dividiendo el
 *     alfa del PNG original con una partición de unidad: apiladas reproducen el original
 *     píxel a píxel) y cada banda entra con un desfase breve, subiendo y apareciendo
 *     como flotando; la saliente se desvanece subiendo ligeramente.
 * Los tres estilos duran lo mismo (TRANSITION_SECONDS) y arrancan en el mismo instante
 * que el pulso de los círculos y el texto rotativo de categoría, así nada se desincroniza.
 *
 * SIN SALTOS NI PARPADEOS (corrección del 2026-12-16, caza de Jose en video: al llegar la
 * rotación a la foto de Ajax los productos «daban un salto, como un parpadeo»): hay DOS
 * capas (doble búfer) que se turnan los papeles. La capa visible NUNCA cambia de foto ni
 * de geometría mientras se ve: la foto siguiente se monta en la capa oculta durante la
 * pausa, ya aparcada en el estado inicial exacto que pide el estilo que le toca, y al
 * terminar la transición la capa saliente se recarga y se reaparca SOLO cuando ya está
 * invisible (fuera del recorte o con opacidad 0). En la versión anterior el traspaso se
 * hacía reseteando las transformaciones de las capas en el mismo instante en que React
 * cambiaba las fotos (setStep asíncrono contra .set() síncrono), y quedaba una ventana
 * de un frame en la que la foto saliente reaparecía en reposo y la entrante saltaba
 * fuera: el parpadeo, más visible al llegar a Ajax por ser su PNG el más pesado.
 *
 * El borde derecho de la caja de recorte de la foto no es una línea recta: sigue el arco
 * exacto del círculo azul (PHOTO_BOX_CLIP_PATH), así el límite de recorte se confunde con
 * el propio círculo en vez de mostrarse como un corte recto.
 *
 * Se usan controles imperativos (useAnimation) para que la animación solo se dispare
 * cuando corresponde (nunca al montar la página) — al cargar, todo queda quieto en reposo
 * hasta que pasa el primer HOLD_MS.
 *
 * Posiciones/tamaños de los círculos y curva de easing sacados del prototipo real de
 * Figma (node-id 323:1185 / 323:1723). Las fotos quedan siempre por delante de los 3
 * círculos, con su borde derecho pinneado al borde derecho del círculo azul.
 */

const EASE_SMART_ANIMATE: [number, number, number, number] = [0.263, -0.008, 0, 0.999];
/** Duración del cambio de foto, igual en los tres estilos. */
const TRANSITION_SECONDS = 1.4;
/**
 * Duración del pulso completo de los círculos (encogerse y volver a crecer). Igual a
 * TRANSITION_SECONDS a propósito: ambos arrancan juntos y terminan juntos (el "in" de los
 * círculos termina justo cuando la foto termina de salir/entrar), pero gracias al reparto
 * interno (`times` en CIRCLE_TRANSITION) el tramo de "in" en sí es más corto/ágil que el de
 * "out", así se siente más rápido aunque ambos ciclos completos duren lo mismo.
 */
const CIRCLE_DURATION_SECONDS = TRANSITION_SECONDS;
/** Se exporta para que otros elementos (ej. el texto rotativo de la categoría) sigan el mismo ritmo. */
export const HERO_CYCLE_HOLD_MS = 3000;
const HOLD_MS = HERO_CYCLE_HOLD_MS;
const CIRCLE_DELAY = 0;

/** Estilos de cambio, en el orden en que se alternan: deslizamiento, fundido con escala, escalonado flotante. */
const STYLE_SLIDE = 0;
const STYLE_FADE = 1;
const STYLE_STAGGER = 2;
const STYLE_COUNT = 3;

/** Escala inicial de la foto entrante en el estilo de fundido (entra apenas más grande y se asienta). */
const FADE_IN_START_SCALE = 1.045;
/** Escala final de la foto saliente en el estilo de fundido. */
const FADE_OUT_END_SCALE = 0.97;
/** Duración de la salida en el estilo escalonado (la entrada escalonada manda el ritmo). */
const STAGGER_OUT_SECONDS = 0.7;
/** Desfase entre bandas en la entrada escalonada y duración de cada banda. */
const STAGGER_STEP_SECONDS = 0.11;
const STAGGER_PART_SECONDS = 0.85;

const IMAGES = [
  "/images/hero/ajax_devices.png",
  "/images/hero/cameras_devices.png",
  "/images/hero/control.png",
  "/images/hero/soporte.png",
  "/images/hero/audio_devices.png",
] as const;

type HeroImageSrc = (typeof IMAGES)[number];

/**
 * Bandas suaves de cada composición para la entrada escalonada (3 por foto, de izquierda
 * a derecha). Generadas desde el PNG original partiendo su alfa con ventanas coseno que
 * suman 1 en cada columna: apiladas son el original exacto, sin cortes visibles.
 */
const IMAGE_PARTS: Record<HeroImageSrc, readonly string[]> = {
  "/images/hero/ajax_devices.png": [
    "/images/hero/parts/ajax_devices_p0.png",
    "/images/hero/parts/ajax_devices_p1.png",
    "/images/hero/parts/ajax_devices_p2.png",
  ],
  "/images/hero/cameras_devices.png": [
    "/images/hero/parts/cameras_devices_p0.png",
    "/images/hero/parts/cameras_devices_p1.png",
    "/images/hero/parts/cameras_devices_p2.png",
  ],
  "/images/hero/control.png": [
    "/images/hero/parts/control_p0.png",
    "/images/hero/parts/control_p1.png",
    "/images/hero/parts/control_p2.png",
  ],
  "/images/hero/soporte.png": [
    "/images/hero/parts/soporte_p0.png",
    "/images/hero/parts/soporte_p1.png",
    "/images/hero/parts/soporte_p2.png",
  ],
  "/images/hero/audio_devices.png": [
    "/images/hero/parts/audio_devices_p0.png",
    "/images/hero/parts/audio_devices_p1.png",
    "/images/hero/parts/audio_devices_p2.png",
  ],
};

/**
 * Todo el componente está pensado para una altura de 500px fija; con aspectRatio
 * 917.2/668 el root mide ≈686.53px de ancho. Estos valores en px (no %) son los mismos
 * porcentajes usados en toda la animación (10.6%, 30.55%, 61.11%, y el círculo BLUE de más
 * abajo) ya convertidos, para poder calcular a mano el arco de recorte de la foto.
 */
const ROOT_WIDTH_PX = 686.53;
const BOX_LEFT_PX = 0.106 * ROOT_WIDTH_PX;
const BOX_TOP_PX = 0.3055 * 500;
const BOX_WIDTH_PX = ROOT_WIDTH_PX - BOX_LEFT_PX - 0.1299 * ROOT_WIDTH_PX;
const BOX_HEIGHT_PX = 0.6111 * 500;
/**
 * En vez de un borde recto, el lado derecho de la caja de recorte de la foto sigue
 * exactamente el arco del círculo azul (mismo centro y radio), como un path SVG:
 * línea recta arriba, arco hacia afuera y de vuelta hacia adentro copiando la curva del
 * círculo, línea recta abajo. Así el límite de recorte se confunde con el propio círculo
 * en vez de mostrarse como un corte recto — no hace falta "esconder" el borde en ningún
 * lado en particular, porque ya no hay borde recto que esconder.
 */
const BLUE_CENTER_X_PX = (0.3299 + 0.5402 / 2) * ROOT_WIDTH_PX;
const BLUE_CENTER_Y_PX = 0.187 * 500 + (0.5402 * ROOT_WIDTH_PX) / 2;
const BLUE_RADIUS_PX = (0.5402 * ROOT_WIDTH_PX) / 2;

function arcXAtY(y: number): number {
  const dy = y - BLUE_CENTER_Y_PX;
  const dx = Math.sqrt(Math.max(BLUE_RADIUS_PX * BLUE_RADIUS_PX - dy * dy, 0));
  return BLUE_CENTER_X_PX + dx;
}

const ARC_TOP_X = arcXAtY(BOX_TOP_PX) - BOX_LEFT_PX;
const ARC_BOTTOM_X = arcXAtY(BOX_TOP_PX + BOX_HEIGHT_PX) - BOX_LEFT_PX;

const PHOTO_BOX_CLIP_PATH = `path('M 0 0 L ${ARC_TOP_X} 0 A ${BLUE_RADIUS_PX} ${BLUE_RADIUS_PX} 0 0 1 ${ARC_BOTTOM_X} ${BOX_HEIGHT_PX} L 0 ${BOX_HEIGHT_PX} Z')`;

/**
 * El pack de control de acceso llega hasta el borde del círculo DORADO en vez del azul —
 * necesita su propia caja (más ancha) y su propio arco de recorte, calculados igual que los
 * de arriba pero con la geometría del círculo GOLD.
 */
const GOLD_CENTER_X_PX = (0.3347 + 0.5866 / 2) * ROOT_WIDTH_PX;
const GOLD_CENTER_Y_PX = 0.1243 * 500 + (0.5866 * ROOT_WIDTH_PX) / 2;
const GOLD_RADIUS_PX = (0.5866 * ROOT_WIDTH_PX) / 2;
const GOLD_BOX_WIDTH_PX = GOLD_CENTER_X_PX + GOLD_RADIUS_PX - BOX_LEFT_PX;
/**
 * Distancia que recorre la foto al deslizarse, y también dónde "aparca" oculta la que
 * todavía no le toca entrar. Tiene que ser al menos tan grande como la caja MÁS ANCHA que
 * exista (la del dorado, para el control de acceso) — si fuera solo BOX_WIDTH_PX (la del
 * azul, más angosta), la foto aparcada podría quedar dentro de la caja más ancha y verse.
 */
const SLIDE_DISTANCE_PX = GOLD_BOX_WIDTH_PX;

function goldArcXAtY(y: number): number {
  const dy = y - GOLD_CENTER_Y_PX;
  const dx = Math.sqrt(Math.max(GOLD_RADIUS_PX * GOLD_RADIUS_PX - dy * dy, 0));
  return GOLD_CENTER_X_PX + dx;
}

const GOLD_ARC_TOP_X = goldArcXAtY(BOX_TOP_PX) - BOX_LEFT_PX;
const GOLD_ARC_BOTTOM_X = goldArcXAtY(BOX_TOP_PX + BOX_HEIGHT_PX) - BOX_LEFT_PX;

const GOLD_CLIP_PATH = `path('M 0 0 L ${GOLD_ARC_TOP_X} 0 A ${GOLD_RADIUS_PX} ${GOLD_RADIUS_PX} 0 0 1 ${GOLD_ARC_BOTTOM_X} ${BOX_HEIGHT_PX} L 0 ${BOX_HEIGHT_PX} Z')`;

/** Ancho y forma de la caja de recorte, por imagen. Todas usan la del círculo azul salvo el control de acceso, que usa la del dorado (más ancha). */
const IMAGE_BOX_WIDTH_PX: Record<HeroImageSrc, number> = {
  "/images/hero/ajax_devices.png": BOX_WIDTH_PX,
  "/images/hero/cameras_devices.png": BOX_WIDTH_PX,
  "/images/hero/control.png": GOLD_BOX_WIDTH_PX,
  "/images/hero/soporte.png": BOX_WIDTH_PX,
  "/images/hero/audio_devices.png": BOX_WIDTH_PX,
};

const IMAGE_CLIP_PATH: Record<HeroImageSrc, string> = {
  "/images/hero/ajax_devices.png": PHOTO_BOX_CLIP_PATH,
  "/images/hero/cameras_devices.png": PHOTO_BOX_CLIP_PATH,
  "/images/hero/control.png": GOLD_CLIP_PATH,
  "/images/hero/soporte.png": PHOTO_BOX_CLIP_PATH,
  "/images/hero/audio_devices.png": PHOTO_BOX_CLIP_PATH,
};

/** El pack Ajax queda más ancho que el de cámaras, así que se corre un poco más a la izquierda para no verse tan pegado al círculo azul. */
const EXTRA_RIGHT_INSET_PX: Record<HeroImageSrc, number> = {
  "/images/hero/ajax_devices.png": 0.049 * BOX_WIDTH_PX,
  "/images/hero/cameras_devices.png": 0,
  "/images/hero/control.png": 0,
  "/images/hero/soporte.png": 0.04 * BOX_WIDTH_PX,
  "/images/hero/audio_devices.png": 0,
};

/** El pack de cámaras queda flotando un poco alto respecto al pack Ajax; se baja un poco. */
const EXTRA_TRANSLATE_Y: Record<HeroImageSrc, string> = {
  "/images/hero/ajax_devices.png": "0px",
  "/images/hero/cameras_devices.png": "7px",
  "/images/hero/control.png": "-5px",
  "/images/hero/soporte.png": "0px",
  "/images/hero/audio_devices.png": "0px",
};

const EXTRA_TRANSLATE_X: Record<HeroImageSrc, string> = {
  "/images/hero/ajax_devices.png": "0px",
  "/images/hero/cameras_devices.png": "1px",
  "/images/hero/control.png": "-57px",
  "/images/hero/soporte.png": "0px",
  "/images/hero/audio_devices.png": "0px",
};

/**
 * El tester de soporte queda más alto que ancho, así que se ve más grande que el resto
 * dentro de la misma caja; se reduce un poco. El control de acceso se agranda un poco más
 * de lo normal, pero al estar anclado abajo-a-la-derecha el sobrante crecía solo hacia
 * arriba y se cortaba contra el techo de la caja (que ya estaba llena al 100% antes de
 * agrandarla) — por eso EXTRA_TRANSLATE_Y lo baja un poco, repartiendo el sobrante entre
 * arriba y abajo en vez de cortar solo arriba.
 */
const EXTRA_SCALE: Record<HeroImageSrc, number> = {
  "/images/hero/ajax_devices.png": 1,
  "/images/hero/cameras_devices.png": 1,
  "/images/hero/control.png": 0.96,
  "/images/hero/soporte.png": 0.8,
  "/images/hero/audio_devices.png": 1,
};

type CircleSpec = {
  color: string;
  border?: string;
  big: { left: number; top: number; size: number };
  small: { left: number; top: number; size: number };
};

const RING: CircleSpec = {
  color: "transparent",
  border: "1px solid rgba(0,0,0,0.18)",
  big: { left: 27.04, top: 0, size: 72.94 },
  small: { left: 27.04, top: 73.5, size: 19.3 },
};

const GOLD: CircleSpec = {
  color: "#E2B65D",
  big: { left: 33.47, top: 12.43, size: 58.66 },
  small: { left: 33.47, top: 75.3, size: 12.87 },
};

const BLUE: CircleSpec = {
  color: "#0563A3",
  big: { left: 32.99, top: 18.7, size: 54.02 },
  small: { left: 33.04, top: 74.55, size: 13.3 },
};

/**
 * Cada círculo (RING/GOLD/BLUE) tiene DOS instancias en el DOM (A y B) que se turnan: en
 * todo momento una está "grande" (visible, en reposo) y la otra "chica" (opacidad 0,
 * escondida). En cada ciclo, la que estaba grande se desvanece por completo (encoge +
 * opacidad a 0, sin volver a crecer — nada de rebote) mientras la otra aparece (crece +
 * opacidad a 1) AL MISMO TIEMPO, con la misma duración — un cruce real entre dos círculos
 * en vez de una sola animación de ida y vuelta, igual que ya se hace con las 2 fotos.
 */
const CIRCLE_TRANSITION = {
  duration: CIRCLE_DURATION_SECONDS,
  delay: CIRCLE_DELAY,
  ease: EASE_SMART_ANIMATE,
};

const SLIDE_TRANSITION = { duration: TRANSITION_SECONDS, ease: EASE_SMART_ANIMATE };
/** Mismo timing exacto que SLIDE_TRANSITION, exportado para sincronizar el texto rotativo de categoría. */
export const HERO_CYCLE_SLIDE_TRANSITION = SLIDE_TRANSITION;

/**
 * Estado en el que una capa queda aparcada (invisible) según el estilo con el que le
 * tocará ENTRAR en la próxima transición:
 * - Deslizamiento: corrida a la derecha, fuera del recorte, lista para entrar deslizando.
 * - Fundido: en su sitio pero con opacidad 0 y la escala inicial del fundido.
 * - Escalonado: en su sitio, con opacidad 1 en la capa y las bandas ocultas una a una
 *   (cada banda manda su propia opacidad); la capa en sí no se ve porque las bandas
 *   arrancan en opacidad 0.
 */
function parkedStyleFor(style: number) {
  if (style === STYLE_FADE) {
    return { x: "0px", opacity: 0, scale: FADE_IN_START_SCALE, y: "0px" };
  }
  if (style === STYLE_STAGGER) {
    return { x: "0px", opacity: 1, scale: 1, y: "0px" };
  }
  return { x: `${SLIDE_DISTANCE_PX}px`, opacity: 1, scale: 1, y: "0px" };
}

function circleBigStyle(spec: CircleSpec) {
  return {
    left: `${spec.big.left}%`,
    top: `${spec.big.top}%`,
    width: `${spec.big.size}%`,
    opacity: 1,
  };
}

function circleSmallStyle(spec: CircleSpec) {
  return {
    left: `${spec.small.left}%`,
    top: `${spec.small.top}%`,
    width: `${spec.small.size}%`,
    opacity: 0,
  };
}

export function HeroAjaxPulseVisual({
  className,
  onCycleStart,
}: {
  className?: string;
  /** Se llama justo al empezar cada ciclo, para que otros elementos (ej. el texto rotativo de categoría) se muevan exactamente en el mismo instante y nunca se desincronicen. */
  onCycleStart?: () => void;
}) {
  const prefersReducedMotion = useReducedMotion();

  // Doble búfer: dos capas que se turnan. `slotSrc[s]` es el índice en IMAGES de la foto
  // que la capa s tiene montada; la capa visible jamás cambia de foto en pantalla.
  const [slotSrc, setSlotSrc] = useState<readonly [number, number]>([0, 1]);
  /** Capa que se ve en reposo (la otra está aparcada, invisible). */
  const [topSlot, setTopSlot] = useState(0);
  /** Capa que renderiza sus bandas suaves (la que entrará con el estilo escalonado), o -1. */
  const [partsSlot, setPartsSlot] = useState(-1);
  /** Disparo de la animación CSS de bandas: capa y número de corrida (la key remonta las bandas y la animación arranca de cero). */
  const [staggerRun, setStaggerRun] = useState<{ slot: number; key: number }>({
    slot: -1,
    key: 0,
  });

  const slotControls = [useAnimation(), useAnimation()];
  const currentSlotRef = useRef(0);
  const transitionCountRef = useRef(0);
  // Espejos en refs de los estados que el ciclo lee dentro de timeouts/promesas: la
  // clausura del efecto quedaría con los valores del primer render si leyera el estado.
  const slotSrcRef = useRef<readonly [number, number]>([0, 1]);
  const staggerRunRef = useRef<{ slot: number; key: number }>({ slot: -1, key: 0 });

  // Dos instancias por círculo (A/B) para el cruce real sin rebote — ver comentario arriba.
  const ringA = useAnimation();
  const ringB = useAnimation();
  const goldA = useAnimation();
  const goldB = useAnimation();
  const blueA = useAnimation();
  const blueB = useAnimation();
  const showingARef = useRef(true);

  const onCycleStartRef = useRef(onCycleStart);
  useEffect(() => {
    onCycleStartRef.current = onCycleStart;
  }, [onCycleStart]);

  /**
   * El banner monta una instancia por breakpoint (móvil/tablet/escritorio) y oculta las
   * demás con CSS: solo anima la que está en pantalla (una oculta con `display: none`
   * nunca intersecta), y se pausa al salir del viewport.
   */
  const rootRef = useRef<HTMLDivElement>(null);
  const [isOnScreen, setIsOnScreen] = useState(false);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => {
      setIsOnScreen(entry.isIntersecting);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (prefersReducedMotion || !isOnScreen) return;

    let timeoutId: number;
    let cancelled = false;

    const runTransition = async () => {
      onCycleStartRef.current?.();

      const style = transitionCountRef.current % STYLE_COUNT;
      const outSlot = currentSlotRef.current;
      const inSlot = 1 - outSlot;
      const outControls = slotControls[outSlot];
      const inControls = slotControls[inSlot];

      if (showingARef.current) {
        void ringA.start(circleSmallStyle(RING), CIRCLE_TRANSITION);
        void goldA.start(circleSmallStyle(GOLD), CIRCLE_TRANSITION);
        void blueA.start(circleSmallStyle(BLUE), CIRCLE_TRANSITION);
        void ringB.start(circleBigStyle(RING), CIRCLE_TRANSITION);
        void goldB.start(circleBigStyle(GOLD), CIRCLE_TRANSITION);
        void blueB.start(circleBigStyle(BLUE), CIRCLE_TRANSITION);
      } else {
        void ringB.start(circleSmallStyle(RING), CIRCLE_TRANSITION);
        void goldB.start(circleSmallStyle(GOLD), CIRCLE_TRANSITION);
        void blueB.start(circleSmallStyle(BLUE), CIRCLE_TRANSITION);
        void ringA.start(circleBigStyle(RING), CIRCLE_TRANSITION);
        void goldA.start(circleBigStyle(GOLD), CIRCLE_TRANSITION);
        void blueA.start(circleBigStyle(BLUE), CIRCLE_TRANSITION);
      }
      showingARef.current = !showingARef.current;

      // La capa entrante queda por encima durante el cambio; solo cambia el apilado,
      // nada de lo visible se mueve por esto.
      setTopSlot(inSlot);

      if (style === STYLE_SLIDE) {
        void outControls.start({ x: `${SLIDE_DISTANCE_PX}px` }, SLIDE_TRANSITION);
        await inControls.start({ x: "0px" }, SLIDE_TRANSITION);
      } else if (style === STYLE_FADE) {
        void outControls.start(
          { opacity: 0, scale: FADE_OUT_END_SCALE },
          SLIDE_TRANSITION,
        );
        await inControls.start({ opacity: 1, scale: 1 }, SLIDE_TRANSITION);
      } else {
        // Escalonado flotante: la saliente se desvanece subiendo un poco y las bandas
        // de la entrante (ya montadas y cargadas durante la pausa) arrancan su CSS.
        void outControls.start(
          { opacity: 0, y: "-12px" },
          { duration: STAGGER_OUT_SECONDS, ease: EASE_SMART_ANIMATE },
        );
        staggerRunRef.current = {
          slot: inSlot,
          key: staggerRunRef.current.key + 1,
        };
        setStaggerRun(staggerRunRef.current);
        await new Promise((resolve) =>
          window.setTimeout(resolve, TRANSITION_SECONDS * 1000),
        );
      }

      // La transición terminó y la capa entrante ya se ve en reposo. Recién ahora, con
      // la saliente invisible (fuera del recorte o con opacidad 0), se le cambia la
      // foto por la siguiente de la rotación y se la aparca en el estado inicial del
      // estilo que le tocará después. Nada visible cambia en este instante.
      const nextSrcIndex = (slotSrcRef.current[inSlot] + 1) % IMAGES.length;
      const nextStyle = (transitionCountRef.current + 1) % STYLE_COUNT;
      const nextSlotSrc: [number, number] = [
        slotSrcRef.current[0],
        slotSrcRef.current[1],
      ];
      nextSlotSrc[outSlot] = nextSrcIndex;
      slotSrcRef.current = nextSlotSrc;
      setSlotSrc(nextSlotSrc);
      setPartsSlot(nextStyle === STYLE_STAGGER ? outSlot : -1);
      if (staggerRunRef.current.slot === outSlot) {
        // La capa que entró escalonada sale ya del papel visible: su corrida de
        // bandas se apaga para que, si vuelve a montar bandas al aparcar, nazcan
        // ocultas y no repetidas en pantalla.
        staggerRunRef.current = { slot: -1, key: staggerRunRef.current.key };
        setStaggerRun(staggerRunRef.current);
      }
      outControls.set(parkedStyleFor(nextStyle));
      currentSlotRef.current = inSlot;
      transitionCountRef.current += 1;
    };

    const scheduleCycle = () => {
      // Un ciclo en curso termina su transición, pero no programa otro si ya se pausó.
      if (cancelled) return;
      timeoutId = window.setTimeout(() => {
        void runTransition().then(scheduleCycle);
      }, HOLD_MS);
    };

    scheduleCycle();
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefersReducedMotion, isOnScreen]);

  const renderSlot = (slot: number) => {
    const src = IMAGES[slotSrc[slot]];
    const showParts = partsSlot === slot;
    const partsAnimating = showParts && staggerRun.slot === slot;
    return (
      <div
        style={{
          position: "absolute",
          left: "10.6%",
          top: "30.55%",
          width: `${IMAGE_BOX_WIDTH_PX[src]}px`,
          height: `${BOX_HEIGHT_PX}px`,
          overflow: "hidden",
          clipPath: IMAGE_CLIP_PATH[src],
          zIndex: topSlot === slot ? 3 : 2,
        }}
      >
        <motion.div
          style={{
            position: "absolute",
            inset: 0,
            x: slot === 0 ? "0px" : `${SLIDE_DISTANCE_PX}px`,
          }}
          animate={slotControls[slot]}
        >
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              right: `${EXTRA_RIGHT_INSET_PX[src]}px`,
              transform: `translate(${EXTRA_TRANSLATE_X[src]}, ${EXTRA_TRANSLATE_Y[src]}) scale(${EXTRA_SCALE[src]})`,
              transformOrigin: "right bottom",
            }}
          >
            {showParts ? (
              <div
                key={partsAnimating ? staggerRun.key : "idle"}
                style={{ position: "absolute", inset: 0 }}
              >
                {IMAGE_PARTS[src].map((partSrc, i) => (
                  <div
                    key={partSrc}
                    style={{
                      position: "absolute",
                      inset: 0,
                      ...(partsAnimating
                        ? {
                            animation: `gc-hero-part-in ${STAGGER_PART_SECONDS}s cubic-bezier(0.263, -0.008, 0, 0.999) ${i * STAGGER_STEP_SECONDS}s both`,
                          }
                        : { opacity: 0 }),
                    }}
                  >
                    <Image
                      src={partSrc}
                      alt=""
                      fill
                      className="object-contain object-right-bottom"
                      sizes="(min-width: 1024px) 700px, 60vw"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <Image
                src={src}
                alt=""
                fill
                className="object-contain object-right-bottom"
                sizes="(min-width: 1024px) 700px, 60vw"
                {...(slot === 0
                  ? { priority: true, fetchPriority: "high" as const }
                  : {})}
              />
            )}
          </div>
        </motion.div>
      </div>
    );
  };

  return (
    <div
      ref={rootRef}
      className={className}
      style={{ position: "relative", height: "100%", width: "auto", aspectRatio: "917.2 / 668" }}
      aria-hidden
    >
      <style>
        {`@keyframes gc-hero-part-in {
          from { opacity: 0; transform: translateY(16px) scale(0.985); }
          to { opacity: 1; transform: translateY(0px) scale(1); }
        }`}
      </style>
      <motion.div
        style={{
          position: "absolute",
          borderRadius: "9999px",
          border: RING.border,
          aspectRatio: "1 / 1",
          zIndex: 0,
          ...circleBigStyle(RING),
        }}
        animate={ringA}
      />
      <motion.div
        style={{
          position: "absolute",
          borderRadius: "9999px",
          border: RING.border,
          aspectRatio: "1 / 1",
          zIndex: 0,
          ...circleSmallStyle(RING),
        }}
        animate={ringB}
      />
      <motion.div
        style={{
          position: "absolute",
          borderRadius: "9999px",
          backgroundColor: GOLD.color,
          aspectRatio: "1 / 1",
          zIndex: 0,
          ...circleBigStyle(GOLD),
        }}
        animate={goldA}
      />
      <motion.div
        style={{
          position: "absolute",
          borderRadius: "9999px",
          backgroundColor: GOLD.color,
          aspectRatio: "1 / 1",
          zIndex: 0,
          ...circleSmallStyle(GOLD),
        }}
        animate={goldB}
      />
      <motion.div
        style={{
          position: "absolute",
          borderRadius: "9999px",
          backgroundColor: BLUE.color,
          aspectRatio: "1 / 1",
          zIndex: 0,
          ...circleBigStyle(BLUE),
        }}
        animate={blueA}
      />
      <motion.div
        style={{
          position: "absolute",
          borderRadius: "9999px",
          backgroundColor: BLUE.color,
          aspectRatio: "1 / 1",
          zIndex: 0,
          ...circleSmallStyle(BLUE),
        }}
        animate={blueB}
      />

      {/*
        El lado derecho de estas cajas ya no es una línea recta: sigue el arco del círculo
        azul (PHOTO_BOX_CLIP_PATH), así el límite de recorte se confunde con el propio
        círculo y la foto se ve deslizarse (entrar/salir) con normalidad, sin necesidad de
        esconderla detrás de los círculos. Las dos capas son el doble búfer: la que se ve
        nunca cambia de foto en pantalla (ver el comentario de cabecera).
      */}
      {renderSlot(0)}
      {renderSlot(1)}
    </div>
  );
}
