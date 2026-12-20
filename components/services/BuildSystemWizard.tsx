"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { TurnstileInstance } from "@marsidev/react-turnstile";
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  Building2,
  Check,
  CheckCircle2,
  Home,
  KeyRound,
  Loader2,
  RotateCcw,
  SendHorizontal,
  Speaker,
  Video,
} from "lucide-react";
import { toast } from "react-toastify";
import { useI18n } from "@/components/i18n/I18nProvider";
import { TurnstileFit } from "@/components/site/TurnstileFit";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { measureOpenAiLeadCreated } from "@/lib/analytics/openai-pixel";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import type {
  ContactPropertyTypeValue,
  ContactServiceValue,
} from "@/modules/site/contact-requests.schema";
import {
  SERVICE_AREA_ZONES,
  isValidLeadEmail,
  isValidLeadName,
  isValidLeadPhone,
  isWizardNeedValue,
  stripUnsafeChars,
  submitServiceLead,
  type ServiceAreaZoneValue,
} from "@/components/services/service-lead";
import {
  AccessDetailFields,
  AlarmDetailFields,
  AudioSystemDetailFields,
  CameraDetailFields,
} from "@/components/services/ServiceDetailFields";
import {
  WIZARD_DRAFT_KEY,
  createEmptyWizardDraft,
  parseWizardDraft,
  serializeWizardDraft,
  type WizardDraft,
} from "@/components/services/build-system-wizard-draft";
import {
  decideWizardPop,
  initWizardStepHistory,
  pushWizardStepEntry,
  readWizardStepMarker,
  registerWizardStepBack,
  replaceWizardStepEntry,
} from "@/lib/wizard-step-history";
import {
  EMPTY_ACCESS_DETAIL,
  EMPTY_ALARM_DETAIL,
  EMPTY_AUDIO_DETAIL,
  EMPTY_CAMERA_DETAIL,
  composeAccessDetailLine,
  composeAlarmDetailLine,
  composeAudioDetailLine,
  composeCameraDetailLine,
  type AccessDetail,
  type AlarmDetail,
  type AudioSystemDetail,
  type CameraDetail,
} from "@/components/services/service-detail-options";

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

const INPUT_CLASS = cn(
  "h-11 w-full rounded-xl border border-border/80 bg-white px-3 py-2.5 text-sm shadow-sm transition",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-0",
  "placeholder:text-muted-foreground/70",
);
const TEXTAREA_CLASS = cn(
  "min-h-[96px] w-full resize-y rounded-xl border border-border/80 bg-white px-3 py-2.5 text-sm shadow-sm transition",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
  "placeholder:text-muted-foreground/70",
);
const ERROR_CLASS = "border-destructive focus-visible:ring-destructive/30";

type NeedValue = "alarmas" | "camaras" | "control-acceso" | "audio";

const TOTAL_STEPS = 6;

type Props = {
  phoneDisplay?: string;
  phoneTel?: string;
};

export function BuildSystemWizard({ phoneDisplay, phoneTel }: Props) {
  const { locale, t } = useI18n();
  const en = locale === "en";

  const [step, setStep] = useState(0);
  const [propertyType, setPropertyType] =
    useState<ContactPropertyTypeValue | null>(null);
  const [needs, setNeeds] = useState<NeedValue[]>([]);
  const [cameraDetail, setCameraDetail] =
    useState<CameraDetail>(EMPTY_CAMERA_DETAIL);
  const [alarmDetail, setAlarmDetail] =
    useState<AlarmDetail>(EMPTY_ALARM_DETAIL);
  const [accessDetail, setAccessDetail] =
    useState<AccessDetail>(EMPTY_ACCESS_DETAIL);
  const [audioDetail, setAudioDetail] =
    useState<AudioSystemDetail>(EMPTY_AUDIO_DETAIL);
  const [notes, setNotes] = useState("");
  const [zone, setZone] = useState<ServiceAreaZoneValue | "">("");
  const [city, setCity] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  /**
   * Sistema preseleccionado por la entrada (agregado de Jose,
   * 2026-12-17): si el cliente llega desde la página de un servicio,
   * la URL trae `?sistema=<need>` y el asistente entra directo al
   * flujo de ese sistema, sin el paso de elección. Se fija una sola
   * vez, en la hidratación; «Empezar de nuevo» lo limpia y el flujo
   * vuelve a ser el general, con su paso de elección.
   */
  const [entryNeed, setEntryNeed] = useState<NeedValue | null>(null);
  const [contactErrors, setContactErrors] = useState<
    Partial<Record<"name" | "phone" | "email", string>>
  >({});
  const [needsError, setNeedsError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  /**
   * Confirmación en dos toques del botón «Empezar de nuevo»: el
   * primer toque lo arma («¿Borrar todo?») por unos segundos y solo
   * el segundo borra; un toque accidental nunca pierde el trabajo.
   */
  const [confirmingStartOver, setConfirmingStartOver] = useState(false);
  const startOverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  /** Espejo de `sent` para el manejador de `popstate`, que se registra una sola vez. */
  const sentRef = useRef(false);
  /**
   * Marcador de paso de la entrada actual del historial según el
   * asistente (ver lib/wizard-step-history): permite saber si el
   * «Atrás» puede delegar en el historial o hay un desfase que
   * resincronizar en memoria.
   */
  const historyStepRef = useRef<number | null>(null);
  /**
   * Sello del último paso atrás ejecutado (corrección del 2026-12-19,
   * «un toque, un paso»): el botón propio y el «Volver» global que
   * delega aquí comparten esta guarda, para que un duplicado
   * fantasma del mismo gesto no baje dos pasos del asistente.
   */
  const lastStepBackAtRef = useRef(0);
  const stepBackOnce = () => {
    const now = Date.now();
    if (now - lastStepBackAtRef.current < 400) return;
    lastStepBackAtRef.current = now;
    window.history.back();
  };
  /** Ruta de la página al montar: distingue un `popstate` que aterriza en la entrada base del asistente de uno que sale de la página. */
  const wizardPathRef = useRef<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileInstance>(null);
  /**
   * Recuperación de la verificación de humano (caza de Jose en vivo,
   * 2026-12-16 20:02: llenó TODO el asistente y su solicitud nunca
   * salió del navegador: el widget de Turnstile no le resolvió y el
   * botón de enviar quedaba deshabilitado EN SILENCIO por
   * `!turnstileToken`, sin explicación ni salida; en los logs del
   * servidor no entró ni un solo POST). Reglas desde entonces:
   * - El botón de enviar NUNCA se deshabilita por falta de token.
   * - Si el cliente toca enviar sin token, se muestra el aviso
   *   visible junto al widget, se relanza el reto y, cuando el token
   *   llega, el envío sale SOLO (sendRequestedRef + efecto).
   * - Si el widget falla (onError), se ofrece «Reintentar
   *   verificación», que lo REMONTA con una llave nueva
   *   (turnstileEpoch): un reset no siempre recupera un widget cuyo
   *   script no cargó.
   * - Si el token expira, se relanza el reto automáticamente.
   * Los datos nunca se pierden: el borrador persiste y el estado del
   * asistente solo se limpia tras un envío aceptado.
   */
  const [turnstileEpoch, setTurnstileEpoch] = useState(0);
  const [turnstileFailed, setTurnstileFailed] = useState(false);
  const [turnstileNotice, setTurnstileNotice] = useState(false);
  const sendRequestedRef = useRef(false);
  const turnstileBoxRef = useRef<HTMLDivElement>(null);

  const retryTurnstile = () => {
    setTurnstileFailed(false);
    setTurnstileEpoch((epoch) => epoch + 1);
  };

  // Borrador persistente (Jose en vivo, 2026-12-16 19:24 y 19:27:
  // llegó al final, tocó atrás para corregir y el asistente
  // REINICIÓ desde el paso 1 con todo perdido). Las respuestas ya
  // vivían en UN solo estado de este componente y «Atrás» solo
  // resta un paso; la pérdida venía de que ese estado era solo
  // memoria: cualquier remontaje completo (salir con el «Volver»
  // global y regresar, recargar, o navegar cruzando los árboles
  // (pub)/(main), que remontan los layouts) dejaba el asistente en
  // cero. Ahora el paso actual y TODAS las respuestas se guardan
  // en sessionStorage tras cada cambio y se restauran al montar:
  // el cliente reentra donde iba, con todo. Al enviar el lead con
  // éxito, el borrador se borra.
  //
  // Segunda corrección del mismo gesto (Jose en vivo, 2026-12-16
  // 19:39, con reproducción en navegador real): «cuando doy atrás no
  // me lleva un paso atrás, me lleva completo». Los 6 pasos vivían
  // en la misma URL sin tocar el historial, así que el atrás del
  // navegador y el «Volver» del sitio (que navega por el historial)
  // no tenían paso interno al que bajar: UNA pulsación desde el
  // paso 4 sacaba del asistente a /services. Ahora cada paso es una
  // entrada del historial con la misma URL y un marcador de paso
  // (lib/wizard-step-history): atrás baja un paso dentro del
  // asistente, con las respuestas intactas, y solo en el paso 1 el
  // atrás sale de la página como siempre.
  const [hydrated, setHydrated] = useState(false);
  const wizardTopRef = useRef<HTMLDivElement>(null);
  const prevStepRef = useRef<number | null>(null);

  // Cada cambio de paso empieza ARRIBA del asistente (ronda 19 de
  // UX, 2026-12-16, sesión con navegador real): al pasar de un paso
  // bajado (p. ej. Detalles, scrolleado hasta el bloque de alarma)
  // al siguiente, la vista conservaba el scroll heredado y el
  // cliente aterrizaba en el FOOTER sin ver la pregunta nueva, o con
  // el título cortado bajo las barras pegajosas. Al montar no se
  // toca el scroll (la llegada a la página es del navegador); solo
  // los cambios de paso posteriores a la hidratación suben.
  useEffect(() => {
    if (!hydrated) return;
    if (prevStepRef.current === null) {
      prevStepRef.current = step;
      return;
    }
    if (prevStepRef.current === step) return;
    const goingBack = step < prevStepRef.current;
    prevStepRef.current = step;
    const toTop = () =>
      wizardTopRef.current?.scrollIntoView({
        block: "start",
        behavior: "auto",
      });
    toTop();
    if (!goingBack) return;
    // Al retroceder, el paso se adopta por `popstate` y la restauración
    // de scroll del navegador reaplica DESPUÉS la posición guardada de
    // esa entrada del historial, pisando el `scrollIntoView` inmediato:
    // el cliente aterrizaba al pie de la tarjeta (UX rondas 20-21,
    // 2026-12-16/17). Se reafirma arriba en el frame siguiente y tras
    // un respiro corto, que es cuando la restauración ya ocurrió.
    const raf = window.requestAnimationFrame(toTop);
    const timer = window.setTimeout(toTop, 80);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [hydrated, step]);

  useEffect(() => {
    let restoredStep = 0;
    let restoredDraft: WizardDraft | null = null;
    try {
      const restored = parseWizardDraft(
        window.sessionStorage.getItem(WIZARD_DRAFT_KEY),
      );
      restoredDraft = restored;
      if (restored) {
        restoredStep = restored.step;
        setStep(restored.step);
        setPropertyType(restored.propertyType);
        setNeeds(restored.needs);
        setCameraDetail(restored.cameraDetail);
        setAlarmDetail(restored.alarmDetail);
        setAccessDetail(restored.accessDetail);
        setAudioDetail(restored.audioDetail);
        setNotes(restored.notes);
        setZone(restored.zone);
        setCity(restored.city);
        setName(restored.name);
        setPhone(restored.phone);
        setEmail(restored.email);
        setSmsConsent(restored.smsConsent);
      }
    } catch {
      // sessionStorage no disponible: el asistente sigue en memoria.
    }
    // Entrada desde la página de un servicio (agregado de Jose,
    // 2026-12-17): la URL trae `?sistema=<need>` y el asistente
    // entra directo al flujo de ese sistema, sin pasar por el paso
    // de elección. Solo manda en una entrada fresca: si el borrador
    // ya trae sistemas elegidos por el propio cliente, su flujo se
    // respeta tal cual; si trae exactamente el mismo sistema
    // (recarga a mitad de flujo), la preselección se reafirma para
    // que el salto del paso se mantenga.
    try {
      const param = new URLSearchParams(window.location.search).get(
        "sistema",
      );
      if (isWizardNeedValue(param)) {
        const draftNeeds = restoredDraft?.needs ?? [];
        const sameAsEntry =
          draftNeeds.length === 1 && draftNeeds[0] === param;
        if (draftNeeds.length === 0 || sameAsEntry) {
          if (draftNeeds.length === 0) {
            setNeeds([param]);
          }
          setEntryNeed(param);
        }
      }
    } catch {
      // Sin URL legible: entrada general, con el paso de elección.
    }
    // Si la entrada actual del historial ya trae marcador (vuelta a
    // la página con atrás/adelante, o remontaje del asistente sobre
    // una de sus entradas), su paso manda sobre el del borrador: es
    // la posición real del cliente en la pila. Si no trae, la
    // llegada queda marcada como paso 1 y se reconstruyen las
    // entradas intermedias del paso restaurado.
    wizardPathRef.current = window.location.pathname;
    const adoptedStep = initWizardStepHistory(restoredStep);
    historyStepRef.current = adoptedStep;
    if (adoptedStep !== restoredStep) {
      setStep(Math.min(adoptedStep, TOTAL_STEPS - 1));
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || sent) return;
    try {
      const draft: WizardDraft = {
        step,
        propertyType,
        needs,
        cameraDetail,
        alarmDetail,
        accessDetail,
        audioDetail,
        notes,
        zone,
        city,
        name,
        phone,
        email,
        smsConsent,
      };
      window.sessionStorage.setItem(
        WIZARD_DRAFT_KEY,
        serializeWizardDraft(draft),
      );
    } catch {
      // Sin almacenamiento disponible: se sigue solo en memoria.
    }
  }, [
    hydrated,
    sent,
    step,
    propertyType,
    needs,
    cameraDetail,
    alarmDetail,
    accessDetail,
    audioDetail,
    notes,
    zone,
    city,
    name,
    phone,
    email,
    smsConsent,
  ]);

  // Atrás/adelante del navegador (y el «Volver» del sitio, que
  // navega por el historial): el destino de la travesía trae el
  // marcador del paso al que se baja, y el asistente lo adopta con
  // las respuestas intactas (siguen en el estado y en el borrador).
  // Sin marcador hay dos casos: si la ruta ya no es la del
  // asistente, la travesía salió de la página y no hay nada que
  // adoptar; si SIGUE siendo la del asistente, el destino solo
  // puede ser su entrada base con el marcador borrado por un commit
  // de Next (ver lib/wizard-step-history) y se adopta el paso 1.
  // Con el lead ya enviado, un destino con marcador intermedio
  // salta directo a la entrada base: el historial no deja pasos
  // fantasma que atrapen al cliente tras completar el flujo.
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const marker = readWizardStepMarker(event.state);
      const decision = decideWizardPop(marker, sentRef.current);
      if (decision.action === "adopt") {
        historyStepRef.current = decision.step;
        setStep(Math.min(decision.step, TOTAL_STEPS - 1));
        return;
      }
      if (decision.action === "collapse") {
        historyStepRef.current = 0;
        try {
          window.history.go(decision.goDelta);
        } catch {
          /* Sin historial disponible: la pantalla de éxito se queda. */
        }
        return;
      }
      if (
        marker === null &&
        !sentRef.current &&
        wizardPathRef.current !== null &&
        window.location.pathname === wizardPathRef.current
      ) {
        historyStepRef.current = 0;
        setStep(0);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Mientras el asistente está montado más allá de su primer paso,
  // el botón global «Volver» delega su toque aquí antes de navegar
  // (lib/wizard-step-history): el toque baja un paso por el
  // historial en vez de salir de la página. Cubre el aterrizaje
  // directo en la página (enlace compartido), donde el botón no
  // tiene rastro interno y caería a su respaldo. En el paso 1, tras
  // enviar o al desmontar, el registro desaparece y el botón se
  // comporta como siempre en todo el sitio.
  useEffect(() => {
    if (!hydrated || sent || step === 0) return;
    return registerWizardStepBack(() => {
      stepBackOnce();
    });
  }, [hydrated, sent, step]);

  const zoneLabel = useMemo(() => {
    const found = SERVICE_AREA_ZONES.find((z) => z.value === zone);
    if (!found) return "";
    const label = en ? found.labelEn : found.labelEs;
    // La zona «outside» guarda su etiqueta en el diccionario (sus
    // labelEs/labelEn van vacíos a propósito): sin este rescate el
    // resumen pintaba «Orlando ()» con paréntesis vacíos (ronda 19
    // de UX, 2026-12-16).
    if (!label && found.value === "outside") {
      return t("servicePage.build.step4.outside");
    }
    return label;
  }, [zone, en, t]);

  /**
   * Con sistema preseleccionado por la entrada, el paso de elección
   * (índice 1) no existe en el recorrido: del tipo de propiedad se
   * salta directo al detalle. La numeración visible se ajusta para
   * no prometer pasos que no van a aparecer («Paso 2 de 5» tras el
   * primero, no «Paso 3 de 6»).
   */
  const skipNeedsStep = entryNeed !== null;
  const displayTotal = skipNeedsStep ? TOTAL_STEPS - 1 : TOTAL_STEPS;
  const displayIndex = skipNeedsStep && step >= 2 ? step - 1 : step;

  const toggleNeed = (value: NeedValue) => {
    setNeedsError(false);
    setNeeds((prev) =>
      prev.includes(value)
        ? prev.filter((n) => n !== value)
        : [...prev, value],
    );
  };

  const canContinue = (): boolean => {
    switch (step) {
      case 0:
        return propertyType !== null;
      case 1:
        return needs.length > 0;
      case 2:
        // El detalle es opcional: nunca frena el avance del asistente.
        return true;
      case 3:
        // La zona basta (Jose, 2026-12-16 19:00): la ciudad es opcional
        // y solo se pide si es otra ciudad fuera de las zonas.
        return zone !== "";
      case 4:
        // El resumen nunca frena: es solo revisión. Los datos de
        // contacto (paso final) se validan al enviar, en `onSend`.
        return true;
      default:
        return true;
    }
  };

  const validateContact = (): boolean => {
    const next: typeof contactErrors = {};
    if (!name.trim()) {
      next.name = t("servicePage.estimate.errors.nameRequired");
    } else if (!isValidLeadName(name)) {
      next.name = t("servicePage.estimate.errors.nameInvalid");
    }
    if (!phone.trim()) {
      next.phone = t("servicePage.estimate.errors.phoneRequired");
    } else if (!isValidLeadPhone(phone)) {
      next.phone = t("servicePage.estimate.errors.phoneInvalid");
    }
    if (!email.trim()) {
      next.email = t("servicePage.estimate.errors.emailRequired");
    } else if (!isValidLeadEmail(email)) {
      next.email = t("servicePage.estimate.errors.emailInvalid");
    }
    setContactErrors(next);
    return Object.keys(next).length === 0;
  };

  /**
   * Avanzar un paso apila su entrada en el historial antes de
   * cambiar el estado: así el atrás del navegador y el «Volver»
   * tienen siempre un paso interno real al que bajar.
   */
  const advanceTo = (nextStep: number) => {
    const target = Math.min(Math.max(nextStep, 0), TOTAL_STEPS - 1);
    if (target === step) return;
    pushWizardStepEntry(target);
    historyStepRef.current = target;
    setStep(target);
  };

  const goNext = () => {
    if (step === 1 && needs.length === 0) {
      setNeedsError(true);
      return;
    }
    // Sin bloqueo por zona (Jose, 2026-12-16 19:22): «otra ciudad»
    // continúa el flujo normal; la ciudad se evalúa al llegar el lead.
    // Los datos de contacto ya no se validan aquí: viven en el paso
    // final y se validan al enviar (ver `onSend`), para que el
    // resumen (paso 5) se vea sin haberlos llenado.
    if (!canContinue()) return;
    // Con sistema preseleccionado por la entrada, del tipo de
    // propiedad se salta directo al detalle (el paso de elección
    // solo aparece en la entrada general).
    advanceTo(step === 0 && skipNeedsStep ? 2 : step + 1);
  };

  /**
   * El «Atrás» del asistente delega en el historial (el `popstate`
   * resultante adopta el paso anterior), para que el botón propio,
   * el «Volver» del sitio y el atrás del navegador sean el MISMO
   * paso atrás y nunca se desincronicen. Solo ante un desfase entre
   * el estado y el marcador de la entrada actual (no debería
   * ocurrir: cada avance apila su entrada) baja en memoria y
   * resincroniza la entrada.
   */
  const goBack = () => {
    if (step === 0) return;
    if (historyStepRef.current === step) {
      stepBackOnce();
      return;
    }
    const target = step - 1;
    replaceWizardStepEntry(target);
    historyStepRef.current = target;
    setStep(target);
  };

  /**
   * «Empezar de nuevo» (pedido de Jose en vivo, 2026-12-16 20:11):
   * la persistencia del borrador hacía que al reentrar a armar
   * OTRO sistema todo saliera pre-llenado, sin forma visible de
   * empezar de cero. Este reinicio es el camino explícito: borra
   * el borrador de sessionStorage, limpia TODAS las respuestas y
   * vuelve al paso 1. La persistencia NO se toca: salir y reentrar
   * a mitad de flujo sigue restaurando; solo este botón borra.
   *
   * El historial se colapsa de una vez a la entrada base del
   * asistente (mismo gesto que tras enviar el lead): si solo se
   * cambiara el paso en memoria, las entradas de los pasos
   * anteriores quedarían bajo la actual y un «Atrás» posterior
   * resucitaría pasos de un flujo ya borrado. El `popstate`
   * resultante aterriza en el marcador 0 y adopta el paso 1.
   * Sirve igual desde la pantalla de éxito («Armar otro sistema»):
   * ahí primero se apaga la bandera de enviado para que el
   * asistente vuelva a ser un flujo vivo en el paso 1.
   */
  const startOver = () => {
    if (startOverTimerRef.current) {
      clearTimeout(startOverTimerRef.current);
      startOverTimerRef.current = null;
    }
    setConfirmingStartOver(false);
    sendRequestedRef.current = false;
    sentRef.current = false;
    setSent(false);
    setIsSubmitting(false);
    const empty = createEmptyWizardDraft();
    setPropertyType(empty.propertyType);
    setNeeds(empty.needs);
    setCameraDetail(empty.cameraDetail);
    setAlarmDetail(empty.alarmDetail);
    setAccessDetail(empty.accessDetail);
    setAudioDetail(empty.audioDetail);
    setNotes(empty.notes);
    setZone(empty.zone);
    setCity(empty.city);
    setName(empty.name);
    setPhone(empty.phone);
    setEmail(empty.email);
    setSmsConsent(empty.smsConsent);
    setContactErrors({});
    setNeedsError(false);
    // Empezar de nuevo es volver a la entrada general: la
    // preselección del servicio se suelta y el paso de elección
    // reaparece para el sistema nuevo.
    setEntryNeed(null);
    // La verificación de humano arranca fresca: un token viejo (o
    // ya consumido por el envío anterior) no pasa al sistema nuevo.
    setTurnstileToken(null);
    setTurnstileFailed(false);
    setTurnstileNotice(false);
    setTurnstileEpoch((epoch) => epoch + 1);
    try {
      window.sessionStorage.removeItem(WIZARD_DRAFT_KEY);
    } catch {
      // Sin almacenamiento disponible: el reinicio en memoria manda.
    }
    if (step > 0 && historyStepRef.current === step) {
      historyStepRef.current = 0;
      setStep(0);
      try {
        window.history.go(-step);
      } catch {
        /* Sin historial disponible: el paso ya quedó en 1. */
      }
      return;
    }
    replaceWizardStepEntry(0);
    historyStepRef.current = 0;
    setStep(0);
  };

  /** Primer toque: arma la confirmación; segundo toque: borra todo. */
  const onStartOverTap = () => {
    if (!confirmingStartOver) {
      setConfirmingStartOver(true);
      if (startOverTimerRef.current) {
        clearTimeout(startOverTimerRef.current);
      }
      startOverTimerRef.current = setTimeout(() => {
        setConfirmingStartOver(false);
        startOverTimerRef.current = null;
      }, 10000);
      return;
    }
    startOver();
  };

  // El temporizador de la confirmación no sobrevive al desmontaje.
  useEffect(() => {
    return () => {
      if (startOverTimerRef.current) {
        clearTimeout(startOverTimerRef.current);
        startOverTimerRef.current = null;
      }
    };
  }, []);

  const primaryService = (): ContactServiceValue => {
    if (needs.includes("alarmas")) return "alarmas";
    if (needs.includes("camaras")) return "camaras";
    if (needs.includes("control-acceso")) return "control-acceso";
    if (needs.includes("audio")) return "audio";
    return "control-acceso";
  };

  const onSend = async () => {
    if (isSubmitting || sent) return;
    // La validación de contacto vive aquí desde el intercambio de
    // pasos (2026-12-17): el resumen se revisa en el paso 5 sin
    // datos, y los datos se piden y se validan en el paso final,
    // al enviar. Si algo falta, los errores se pintan junto a cada
    // campo y nada sale; el flujo diferido de Turnstile de abajo
    // queda intacto (al llegar el token, el efecto vuelve a entrar
    // por esta misma puerta).
    if (!validateContact()) return;
    if (!turnstileToken) {
      // Sin token NO se pierde nada ni se bloquea en silencio: se
      // avisa junto al widget, se relanza el reto y el envío sale
      // solo en cuanto el token llega (efecto bajo onSend).
      sendRequestedRef.current = true;
      setTurnstileNotice(true);
      turnstileRef.current?.reset();
      turnstileBoxRef.current?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
      return;
    }
    const needLabelsEs: Record<NeedValue, string> = {
      alarmas: "Alarmas",
      camaras: "Cámaras",
      "control-acceso": "Control de acceso",
      audio: "Sistemas de audio",
    };
    const lines = [
      "Solicitud desde el cotizador Arma tu sistema.",
      `Tipo de propiedad: ${propertyType === "comercial" ? "Comercial" : "Residencial"}`,
      `Servicios: ${needs.map((n) => needLabelsEs[n]).join(", ")}`,
    ];
    // Líneas de detalle estructuradas: solo lo que el cliente llenó.
    if (needs.includes("camaras")) {
      const line = composeCameraDetailLine(cameraDetail, "es");
      if (line) lines.push(line);
    }
    if (needs.includes("alarmas")) {
      const line = composeAlarmDetailLine(alarmDetail, "es");
      if (line) lines.push(line);
    }
    if (needs.includes("control-acceso")) {
      const line = composeAccessDetailLine(accessDetail, "es");
      if (line) lines.push(line);
    }
    if (needs.includes("audio")) {
      const line = composeAudioDetailLine(audioDetail, "es");
      if (line) lines.push(line);
    }
    const zoneEs =
      SERVICE_AREA_ZONES.find((z) => z.value === zone)?.labelEs ?? "";
    lines.push(`Zona: ${zoneEs}`);
    if (city.trim()) {
      lines.push(`Ciudad: ${stripUnsafeChars(city)}`);
    } else if (zone === "outside") {
      // Sin ciudad escrita (puede no saberla): el lead lo dice
      // explícito para que el negocio evalúe el caso al recibirlo.
      lines.push("Ciudad: no indicada");
    }
    const cleanNotes = stripUnsafeChars(notes);
    if (cleanNotes) {
      lines.push(`Mensaje del cliente: ${cleanNotes}`);
    }

    setIsSubmitting(true);
    const result = await submitServiceLead(
      {
        name,
        email,
        phone,
        subject: en
          ? "Build your system: free estimate"
          : "Arma tu sistema: estimado gratis",
        service: primaryService(),
        propertyType: propertyType ?? "residencial",
        message: lines.join("\n"),
        smsConsent,
      },
      turnstileToken,
    );
    setIsSubmitting(false);

    if (!result.ok) {
      turnstileRef.current?.reset();
      setTurnstileToken(null);
      if (result.status === 429 || result.code === "RATE_LIMIT") {
        toast.error(t("servicePage.estimate.errors.rateLimit"));
      } else if (result.code === "TURNSTILE") {
        toast.error(t("servicePage.estimate.errors.turnstileFailed"));
      } else {
        toast.error(t("servicePage.estimate.errors.generic"));
      }
      return;
    }
    measureOpenAiLeadCreated();
    // Lead enviado: el borrador se limpia para que la próxima
    // visita empiece el asistente desde cero, y el historial deja
    // de adoptar pasos (el `popstate` salta a la entrada base).
    try {
      window.sessionStorage.removeItem(WIZARD_DRAFT_KEY);
    } catch {
      // Sin almacenamiento disponible: nada que limpiar.
    }
    sentRef.current = true;
    setSent(true);
    toast.success(t("contactPage.toastSent"));
  };

  // Envío diferido por la verificación: si el cliente tocó «enviar»
  // sin token y el reto de Turnstile resuelve después, la solicitud
  // sale sola sin obligarlo a tocar de nuevo (ni a rellenar nada).
  const onSendRef = useRef(onSend);
  useEffect(() => {
    onSendRef.current = onSend;
  });
  useEffect(() => {
    if (turnstileToken && sendRequestedRef.current) {
      sendRequestedRef.current = false;
      void onSendRef.current();
    }
  }, [turnstileToken]);

  const optionCardClass = (selected: boolean) =>
    cn(
      "flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition sm:p-5",
      selected
        ? "border-primary bg-primary/[0.06] ring-1 ring-primary/30"
        : "border-border/70 bg-white hover:border-primary/40 hover:bg-primary/[0.03]",
    );

  if (sent) {
    return (
      <div className="rounded-2xl border border-border/60 bg-card p-6 text-center shadow-soft sm:p-10">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/25">
          <CheckCircle2 className="h-7 w-7" strokeWidth={2} aria-hidden />
        </span>
        <h2
          className={cn(
            inter.className,
            "mt-4 text-xl font-bold text-foreground sm:text-2xl",
          )}
        >
          {t("servicePage.build.successTitle")}
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
          {t("servicePage.build.successDescription")}
        </p>
        {/* Camino visible para cotizar otro espacio sin salir de la
            página (pedido de Jose, 2026-12-16 20:11): el borrador
            ya se limpió al enviar, pero el cliente necesita el
            botón que lo lleva al asistente limpio en el paso 1. */}
        <Button
          type="button"
          onClick={startOver}
          className="mt-6 h-11 rounded-xl px-5 text-sm font-semibold"
        >
          <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
          {t("servicePage.build.buildAnother")}
        </Button>
      </div>
    );
  }

  // Navegación del paso (orden de Jose, 2026-12-16 19:38): el
  // «Atrás» vivía SOLO al fondo del formulario y Jose nunca lo vio;
  // retrocedía con el «Volver» del sitio o el atrás del navegador
  // y salía completo del asistente. La fila vive ahora UNA sola
  // vez, arriba, en una barra pegajosa bajo el progreso: «Atrás»
  // (pastilla clara con flecha y texto) a la izquierda y
  // «Continuar» / el envío a la derecha, visibles sin bajar en
  // todos los pasos. La fila duplicada del fondo se eliminó a
  // propósito: dos parejas idénticas de botones a la vista en los
  // pasos cortos confunden más de lo que ayudan, y la barra
  // pegajosa ya garantiza que avanzar o retroceder nunca obligue
  // a bajar al fondo.
  // Tamaño ÚNICO de los botones de la barra (caza de Jose,
  // 2026-12-16 19:43: «El botón de continuar es más grande que el
  // de atrás»): «Continuar» traía px-6 y «Atrás» px-5 y se veían
  // de distinto tamaño y desalineados. Los tres botones de la
  // barra (Atrás, Continuar y el envío del paso final) comparten
  // EXACTAMENTE la misma clase de tamaño: h-11 (44px), px-5
  // (20px por lado), text-sm y font-semibold; solo cambia el
  // color y el ancho que pide cada texto.
  const navButtonClass = "h-11 rounded-xl px-5 text-sm font-semibold";
  const stepNav = (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={goBack}
        disabled={step === 0 || isSubmitting}
        className={cn(navButtonClass, "order-1")}
      >
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden />
        {t("servicePage.build.back")}
      </Button>
      {/* «Empezar de nuevo» (pedido de Jose, 2026-12-16 20:11):
          visible en TODOS los pasos dentro de la misma barra
          pegajosa. En móvil ocupa su propia fila a todo el ancho
          bajo Atrás/Continuar para que nunca quede apretado ni
          escondido; desde sm va centrado entre ambos. La
          confirmación es en dos toques dentro del mismo botón:
          el primero lo pone en «¿Borrar todo?» por unos segundos
          y solo el segundo ejecuta el reinicio. */}
      <Button
        type="button"
        variant="ghost"
        onClick={onStartOverTap}
        disabled={isSubmitting}
        aria-live="polite"
        className={cn(
          navButtonClass,
          "order-3 w-full justify-center sm:order-2 sm:w-auto",
          confirmingStartOver
            ? "bg-destructive/10 text-destructive hover:bg-destructive/15 hover:text-destructive"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
        {confirmingStartOver
          ? t("servicePage.build.startOverConfirm")
          : t("servicePage.build.startOver")}
      </Button>
      {step < TOTAL_STEPS - 1 ? (
        <Button
          type="button"
          onClick={goNext}
          disabled={!canContinue()}
          className={cn(navButtonClass, "order-2 sm:order-3")}
        >
          {t("servicePage.build.continue")}
          <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
        </Button>
      ) : (
        <Button
          type="button"
          onClick={onSend}
          disabled={isSubmitting}
          aria-busy={isSubmitting}
          className={cn(navButtonClass, "order-2 sm:order-3")}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
              {t("servicePage.build.sending")}
            </>
          ) : (
            <>
              <SendHorizontal className="mr-2 h-4 w-4" aria-hidden />
              {t("servicePage.build.send")}
            </>
          )}
        </Button>
      )}
    </>
  );

  return (
    <div
      ref={wizardTopRef}
      className="rounded-2xl border border-border/60 bg-card p-5 shadow-soft sm:p-8"
    >
      {/* Progreso */}
      <div className="flex items-center justify-between gap-4">
        <p
          className={cn(
            inter.className,
            "text-xs font-semibold uppercase tracking-[0.1em] text-primary",
          )}
        >
          {t("servicePage.build.stepOf")
            .replace("{n}", String(displayIndex + 1))
            .replace("{total}", String(displayTotal))}
        </p>
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted sm:max-w-[240px]">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${((displayIndex + 1) / displayTotal) * 100}%` }}
          />
        </div>
      </div>

      {/* Barra de navegación pegajosa: fondo sólido de la tarjeta y
          borde inferior sutil para no tapar el contenido al bajar.
          El `top` usa las constantes CSS del sitio (sin medición en
          runtime, regla iOS de la casa): en móvil la banda «Volver»
          no es pegajosa y solo cuenta el header; desde 640px la
          banda sí lo es (51px) y se suma su altura. z-30 queda bajo
          el header (z-50) y la banda «Volver» (z-40), y la barra es
          interna a la tarjeta, así que no choca con la barra fija
          inferior de las páginas de servicio ni con el chat. */}
      <div className="sticky top-[var(--site-header-height)] z-30 -mx-5 mt-4 border-b border-border/60 bg-card px-5 py-3 sm:-mx-8 sm:top-[calc(var(--site-header-height)+var(--site-back-band-height))] sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {stepNav}
        </div>
      </div>

      <div className="mt-6">
        {step === 0 ? (
          <div>
            <h2 className={cn(inter.className, "text-xl font-bold text-foreground sm:text-2xl")}>
              {t("servicePage.build.step1.title")}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {t("servicePage.build.step1.description")}
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {(
                [
                  {
                    value: "residencial" as const,
                    icon: Home,
                    title: t("servicePage.build.step1.home"),
                    desc: t("servicePage.build.step1.homeDesc"),
                  },
                  {
                    value: "comercial" as const,
                    icon: Building2,
                    title: t("servicePage.build.step1.business"),
                    desc: t("servicePage.build.step1.businessDesc"),
                  },
                ]
              ).map((option) => {
                const Icon = option.icon;
                const selected = propertyType === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      // Un toque por decisión (revisión UX 2026-12-16):
                      // elegir casa o negocio avanza solo al paso 2;
                      // con Atrás se puede volver y cambiar. El avance
                      // pasa por advanceTo para apilar la entrada del
                      // paso en el historial, como cualquier otro.
                      // Con sistema preseleccionado por la entrada, el
                      // avance salta directo al detalle (índice 2).
                      setPropertyType(option.value);
                      advanceTo(skipNeedsStep ? 2 : 1);
                    }}
                    aria-pressed={selected}
                    className={optionCardClass(selected)}
                  >
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                      <Icon className="h-5 w-5" strokeWidth={2} aria-hidden />
                    </span>
                    <span>
                      <span className="block text-[15px] font-bold text-foreground">
                        {option.title}
                      </span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">
                        {option.desc}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : step === 1 ? (
          <div>
            <h2 className={cn(inter.className, "text-xl font-bold text-foreground sm:text-2xl")}>
              {t("servicePage.build.step2.title")}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {t("servicePage.build.step2.description")}
            </p>
            <div className="mt-5 grid gap-3">
              {(
                [
                  {
                    value: "alarmas" as const,
                    icon: BellRing,
                    title: t("servicePage.build.step2.alarms"),
                    desc: t("servicePage.build.step2.alarmsDesc"),
                  },
                  {
                    value: "camaras" as const,
                    icon: Video,
                    title: t("servicePage.build.step2.cameras"),
                    desc: t("servicePage.build.step2.camerasDesc"),
                  },
                  {
                    value: "control-acceso" as const,
                    icon: KeyRound,
                    title: t("servicePage.build.step2.access"),
                    desc: t("servicePage.build.step2.accessDesc"),
                  },
                  {
                    value: "audio" as const,
                    icon: Speaker,
                    title: t("servicePage.build.step2.audio"),
                    desc: t("servicePage.build.step2.audioDesc"),
                  },
                ]
              ).map((option) => {
                const Icon = option.icon;
                const selected = needs.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => toggleNeed(option.value)}
                    aria-pressed={selected}
                    className={optionCardClass(selected)}
                  >
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                      <Icon className="h-5 w-5" strokeWidth={2} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-bold text-foreground">
                        {option.title}
                      </span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">
                        {option.desc}
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className={cn(
                        "mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-white text-transparent",
                      )}
                    >
                      <Check className="h-4 w-4" strokeWidth={2.5} />
                    </span>
                  </button>
                );
              })}
            </div>
            {needsError ? (
              <p className="mt-3 text-sm text-destructive" role="alert">
                {t("servicePage.build.step2.selectAtLeastOne")}
              </p>
            ) : null}
          </div>
        ) : step === 2 ? (
          <div>
            <h2 className={cn(inter.className, "text-xl font-bold text-foreground sm:text-2xl")}>
              {t("servicePage.build.step3.title")}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {t("servicePage.build.step3.description")}
            </p>
            {skipNeedsStep ? (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-primary/25 bg-primary/[0.06] px-4 py-3">
                <p className="text-sm font-medium text-foreground">
                  {t("servicePage.build.step3.presetBuilding")}:{" "}
                  <span className="font-bold">
                    {needs
                      .map((n) =>
                        n === "alarmas"
                          ? t("servicePage.build.step2.alarms")
                          : n === "camaras"
                            ? t("servicePage.build.step2.cameras")
                            : n === "audio"
                              ? t("servicePage.build.step2.audio")
                              : t("servicePage.build.step2.access"),
                      )
                      .join(", ")}
                  </span>
                </p>
                {/* Cambiar de sistema sin perder nada (agregado de
                    Jose, 2026-12-17): la elección no se impone al
                    entrar, pero queda a un toque desde el detalle;
                    ir y volver no toca ninguna respuesta. */}
                <button
                  type="button"
                  onClick={() => advanceTo(1)}
                  className="text-sm font-semibold text-primary underline underline-offset-2"
                >
                  {t("servicePage.build.step3.presetChange")}
                </button>
              </div>
            ) : null}
            <div className="mt-5 space-y-5">
              {needs.includes("camaras") ? (
                <CameraDetailFields
                  value={cameraDetail}
                  onChange={setCameraDetail}
                />
              ) : null}
              {needs.includes("alarmas") ? (
                <AlarmDetailFields
                  value={alarmDetail}
                  onChange={setAlarmDetail}
                />
              ) : null}
              {needs.includes("control-acceso") ? (
                <AccessDetailFields
                  value={accessDetail}
                  onChange={setAccessDetail}
                />
              ) : null}
              {needs.includes("audio") ? (
                <AudioSystemDetailFields
                  value={audioDetail}
                  onChange={setAudioDetail}
                />
              ) : null}
            </div>
          </div>
        ) : step === 3 ? (
          <div>
            <h2 className={cn(inter.className, "text-xl font-bold text-foreground sm:text-2xl")}>
              {t("servicePage.build.step4.title")}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {t("servicePage.build.step4.description")}
            </p>
            <div className="mt-5 space-y-4">
              <div className="space-y-2">
                <Label>{t("servicePage.build.step4.zoneLabel")}</Label>
                {/* Zonas como botones táctiles (revisión UX
                    2026-12-16): un toque, sin desplegable nativo,
                    igual que el resto de decisiones del asistente. */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {SERVICE_AREA_ZONES.map((z) => {
                    const selected = zone === z.value;
                    return (
                      <button
                        key={z.value}
                        type="button"
                        onClick={() =>
                          setZone(z.value as ServiceAreaZoneValue)
                        }
                        aria-pressed={selected}
                        className={cn(
                          "min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition",
                          selected
                            ? "border-primary bg-primary/10 text-primary ring-1 ring-primary/30"
                            : "border-border/80 bg-white text-foreground hover:border-primary/40",
                        )}
                      >
                        {z.value === "outside"
                          ? t("servicePage.build.step4.outside")
                          : en
                            ? z.labelEn
                            : z.labelEs}
                      </button>
                    );
                  })}
                </div>
              </div>
              {zone === "outside" ? (
                <div className="space-y-2">
                  <Label htmlFor="build-city">
                    {t("servicePage.build.step4.cityLabel")} (
                    {en ? "optional" : "opcional"})
                  </Label>
                  <input
                    id="build-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    autoComplete="address-level2"
                    maxLength={80}
                    className={INPUT_CLASS}
                    placeholder={t("servicePage.build.step4.cityPlaceholder")}
                  />
                </div>
              ) : null}
            </div>
          </div>
        ) : step === 5 ? (
          <div>
            <h2 className={cn(inter.className, "text-xl font-bold text-foreground sm:text-2xl")}>
              {t("servicePage.build.step5.title")}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {t("servicePage.build.step5.description")}
            </p>
            <div className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="build-name">
                    {t("servicePage.estimate.nameLabel")}
                    <span aria-hidden className="text-destructive"> *</span>
                  </Label>
                  <input
                    id="build-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    maxLength={100}
                    className={cn(INPUT_CLASS, contactErrors.name && ERROR_CLASS)}
                    placeholder={t("servicePage.estimate.namePlaceholder")}
                  />
                  {contactErrors.name ? (
                    <p className="text-sm text-destructive" role="alert">
                      {contactErrors.name}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="build-phone">
                    {t("servicePage.estimate.phoneLabel")}
                    <span aria-hidden className="text-destructive"> *</span>
                  </Label>
                  <input
                    id="build-phone"
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    autoComplete="tel"
                    maxLength={40}
                    className={cn(INPUT_CLASS, contactErrors.phone && ERROR_CLASS)}
                    placeholder={t("servicePage.estimate.phonePlaceholder")}
                  />
                  {contactErrors.phone ? (
                    <p className="text-sm text-destructive" role="alert">
                      {contactErrors.phone}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="build-email">
                  {t("servicePage.estimate.emailLabel")}
                  <span aria-hidden className="text-destructive"> *</span>
                </Label>
                <input
                  id="build-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  maxLength={160}
                  className={cn(INPUT_CLASS, contactErrors.email && ERROR_CLASS)}
                  placeholder={t("servicePage.estimate.emailPlaceholder")}
                />
                {contactErrors.email ? (
                  <p className="text-sm text-destructive" role="alert">
                    {contactErrors.email}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="build-notes">
                  {t("servicePage.build.step5.messageLabel")}
                </Label>
                <textarea
                  id="build-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={1200}
                  className={TEXTAREA_CLASS}
                  placeholder={t("servicePage.build.step5.messagePlaceholder")}
                />
              </div>
              <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                <input
                  type="checkbox"
                  checked={smsConsent}
                  onChange={(e) => setSmsConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-primary"
                />
                <span>{t("contactPage.smsConsentLabel")}</span>
              </label>
            </div>
            {/* La verificación de humano vive en este paso final,
                junto al botón de enviar (antes vivía en el resumen):
                el flujo diferido de `onSend` hace scroll hasta esta
                caja y el envío sale solo cuando el token llega. */}
            <div className="mt-5" ref={turnstileBoxRef}>
              <TurnstileFit
                key={turnstileEpoch}
                ref={turnstileRef}
                siteKey={TURNSTILE_SITE_KEY}
                onSuccess={(token) => {
                  setTurnstileToken(token);
                  setTurnstileFailed(false);
                  setTurnstileNotice(false);
                }}
                onExpire={() => {
                  setTurnstileToken(null);
                  turnstileRef.current?.reset();
                }}
                onError={() => {
                  setTurnstileToken(null);
                  setTurnstileFailed(true);
                }}
                options={{
                  theme: "light",
                  language: locale === "es" ? "es" : "en",
                  size: "flexible",
                }}
              />
              {!turnstileToken && (turnstileFailed || turnstileNotice) ? (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
                >
                  <p>{t("servicePage.estimate.errors.turnstilePending")}</p>
                  <button
                    type="button"
                    onClick={retryTurnstile}
                    className="mt-2 font-semibold text-primary underline underline-offset-2"
                  >
                    {t("servicePage.estimate.errors.turnstileRetry")}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div>
            <h2 className={cn(inter.className, "text-xl font-bold text-foreground sm:text-2xl")}>
              {t("servicePage.build.summary.title")}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {t("servicePage.build.summary.description")}
            </p>
            <dl className="mt-5 space-y-3 rounded-2xl border border-border/60 bg-muted/30 p-4 sm:p-5">
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                <dt className="font-semibold text-foreground">
                  {t("servicePage.build.summary.protectLabel")}:
                </dt>
                <dd className="text-muted-foreground">
                  {propertyType === "comercial"
                    ? t("servicePage.build.step1.business")
                    : t("servicePage.build.step1.home")}
                </dd>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                <dt className="font-semibold text-foreground">
                  {t("servicePage.build.summary.needsLabel")}:
                </dt>
                <dd className="text-muted-foreground">
                  {needs
                    .map((n) =>
                      n === "alarmas"
                        ? t("servicePage.build.step2.alarms")
                        : n === "camaras"
                          ? t("servicePage.build.step2.cameras")
                          : n === "audio"
                            ? t("servicePage.build.step2.audio")
                            : t("servicePage.build.step2.access"),
                    )
                    .join(", ")}
                </dd>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                <dt className="font-semibold text-foreground">
                  {t("servicePage.build.summary.sizeLabel")}:
                </dt>
                <dd className="text-muted-foreground">
                  {[
                    needs.includes("camaras")
                      ? composeCameraDetailLine(cameraDetail, en ? "en" : "es")
                      : null,
                    needs.includes("alarmas")
                      ? composeAlarmDetailLine(alarmDetail, en ? "en" : "es")
                      : null,
                    needs.includes("control-acceso")
                      ? composeAccessDetailLine(accessDetail, en ? "en" : "es")
                      : null,
                    needs.includes("audio")
                      ? composeAudioDetailLine(audioDetail, en ? "en" : "es")
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || t("servicePage.build.step3.notSure")}
                </dd>
              </div>
              {notes.trim() ? (
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                  <dt className="font-semibold text-foreground">
                    {t("servicePage.build.summary.notesLabel")}:
                  </dt>
                  <dd className="text-muted-foreground">{notes.trim()}</dd>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                <dt className="font-semibold text-foreground">
                  {t("servicePage.build.summary.cityLabel")}:
                </dt>
                <dd className="text-muted-foreground">
                  {city.trim()
                    ? `${city} (${zoneLabel})`
                    : zone === "outside"
                      ? `${zoneLabel} (${t("servicePage.build.summary.cityNotProvided")})`
                      : zoneLabel}
                </dd>
              </div>
              {/* La línea de contacto solo se pinta si ya hay datos:
                  el resumen va ANTES de pedirlos (paso 5 de 6), así
                  que en la primera pasada no existen, y mostrarla
                  vacía sería un renglón fantasma. Al volver atrás
                  desde el paso de datos, aparece con lo ya escrito. */}
              {name.trim() || phone.trim() || email.trim() ? (
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                  <dt className="font-semibold text-foreground">
                    {t("servicePage.build.summary.contactLabel")}:
                  </dt>
                  <dd className="text-muted-foreground">
                    {[name, phone, email]
                      .map((part) => part.trim())
                      .filter(Boolean)
                      .join(" · ")}
                  </dd>
                </div>
              ) : null}
            </dl>
            {needs.includes("alarmas") ? (
              <p className="mt-4 rounded-xl border border-primary/25 bg-primary/[0.06] px-4 py-3 text-sm font-medium text-foreground">
                {propertyType === "comercial"
                  ? t("servicePage.build.summary.monitoringCommercial")
                  : t("servicePage.build.summary.monitoringResidential")}
              </p>
            ) : null}
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              {t("servicePage.build.summary.freeNote")}
            </p>
            {zone === "outside" ? (
              <p className="mt-3 rounded-xl border border-primary/25 bg-primary/[0.06] px-4 py-3 text-sm font-medium text-foreground">
                {t("servicePage.build.summary.outsideNote")}
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
