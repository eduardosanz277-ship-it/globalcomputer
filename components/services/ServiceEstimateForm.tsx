"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { TurnstileInstance } from "@marsidev/react-turnstile";
import {
  CalendarCheck,
  CheckCircle2,
  Loader2,
  SendHorizontal,
} from "lucide-react";
import { toast } from "react-toastify";
import { useI18n } from "@/components/i18n/I18nProvider";
import { TurnstileFit } from "@/components/site/TurnstileFit";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { measureOpenAiLeadCreated } from "@/lib/analytics/openai-pixel";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import {
  CONTACT_SERVICE_OPTIONS,
  type ContactPropertyTypeValue,
  type ContactServiceValue,
} from "@/modules/site/contact-requests.schema";
import {
  isValidLeadEmail,
  isValidLeadName,
  isValidLeadPhone,
  stripUnsafeChars,
  submitServiceLead,
} from "@/components/services/service-lead";
import {
  AccessDetailFields,
  AlarmDetailFields,
  AudioSystemDetailFields,
  CameraDetailFields,
} from "@/components/services/ServiceDetailFields";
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
  "min-h-[110px] w-full resize-y rounded-xl border border-border/80 bg-white px-3 py-2.5 text-sm shadow-sm transition",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
  "placeholder:text-muted-foreground/70",
);
const ERROR_CLASS = "border-destructive focus-visible:ring-destructive/30";

type Props = {
  /** Servicio preseleccionado según la página donde vive el formulario. */
  defaultService: ContactServiceValue;
  serviceName: string;
  serviceNameEn?: string | null;
  className?: string;
};

type FieldErrors = Partial<
  Record<"name" | "phone" | "email" | "city", string>
>;

export function ServiceEstimateForm({
  defaultService,
  serviceName,
  serviceNameEn,
  className,
}: Props) {
  const { locale, t } = useI18n();
  const displayServiceName =
    locale === "en" ? serviceNameEn?.trim() || serviceName : serviceName;

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [service, setService] = useState<ContactServiceValue>(defaultService);
  const [propertyType, setPropertyType] =
    useState<ContactPropertyTypeValue>("residencial");
  const [city, setCity] = useState("");
  const [cameraDetail, setCameraDetail] =
    useState<CameraDetail>(EMPTY_CAMERA_DETAIL);
  const [alarmDetail, setAlarmDetail] =
    useState<AlarmDetail>(EMPTY_ALARM_DETAIL);
  const [accessDetail, setAccessDetail] =
    useState<AccessDetail>(EMPTY_ACCESS_DETAIL);
  const [audioDetail, setAudioDetail] =
    useState<AudioSystemDetail>(EMPTY_AUDIO_DETAIL);
  const [message, setMessage] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileInstance>(null);
  // Recuperación de la verificación de humano: mismo callejón sin
  // salida que cazó Jose en el asistente (2026-12-16 20:02) — el
  // botón quedaba deshabilitado en silencio si el widget no
  // resolvía y la solicitud nunca salía del navegador. El botón ya
  // no se deshabilita por falta de token; sin token se avisa junto
  // al widget, se relanza el reto y el envío sale solo al llegar el
  // token; si el widget falla, «Reintentar verificación» lo remonta.
  const [turnstileEpoch, setTurnstileEpoch] = useState(0);
  const [turnstileFailed, setTurnstileFailed] = useState(false);
  const [turnstileNotice, setTurnstileNotice] = useState(false);

  // Borrador persistente (ronda 19 de UX, 2026-12-16, sesión con
  // navegador real): el cliente escribía nombre y teléfono, tocaba
  // atrás del navegador y al volver el formulario estaba VACÍO; el
  // asistente ya guardaba su borrador en sessionStorage y este
  // formulario no. Ahora el borrador vive en sessionStorage por
  // servicio, se restaura al montar y se borra solo al enviar.
  const draftKey = `gc-estimate-draft-${defaultService}`;
  const draftRestoredRef = useRef(false);
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(draftKey);
      if (raw) {
        const draft = JSON.parse(raw) as Record<string, unknown>;
        if (typeof draft.name === "string") setName(draft.name);
        if (typeof draft.phone === "string") setPhone(draft.phone);
        if (typeof draft.email === "string") setEmail(draft.email);
        if (typeof draft.city === "string") setCity(draft.city);
        if (typeof draft.message === "string") setMessage(draft.message);
        if (draft.propertyType === "comercial" || draft.propertyType === "residencial") {
          setPropertyType(draft.propertyType);
        }
        if (typeof draft.smsConsent === "boolean") setSmsConsent(draft.smsConsent);
        if (draft.cameraDetail && typeof draft.cameraDetail === "object") {
          setCameraDetail({ ...EMPTY_CAMERA_DETAIL, ...(draft.cameraDetail as Partial<CameraDetail>) });
        }
        if (draft.alarmDetail && typeof draft.alarmDetail === "object") {
          setAlarmDetail({ ...EMPTY_ALARM_DETAIL, ...(draft.alarmDetail as Partial<AlarmDetail>) });
        }
        if (draft.accessDetail && typeof draft.accessDetail === "object") {
          setAccessDetail({ ...EMPTY_ACCESS_DETAIL, ...(draft.accessDetail as Partial<AccessDetail>) });
        }
        if (draft.audioDetail && typeof draft.audioDetail === "object") {
          setAudioDetail({ ...EMPTY_AUDIO_DETAIL, ...(draft.audioDetail as Partial<AudioSystemDetail>) });
        }
      }
    } catch {
      // sessionStorage no disponible: el formulario sigue en memoria.
    }
    draftRestoredRef.current = true;
    // Solo al montar, con la clave del servicio de esta página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!draftRestoredRef.current || sent) return;
    try {
      window.sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          name, phone, email, city, message, propertyType, smsConsent,
          cameraDetail, alarmDetail, accessDetail, audioDetail,
        }),
      );
    } catch {
      // Sin almacenamiento no hay borrador; el formulario sigue usable.
    }
  }, [
    name, phone, email, city, message, propertyType, smsConsent,
    cameraDetail, alarmDetail, accessDetail, audioDetail, draftKey, sent,
  ]);
  useEffect(() => {
    if (!sent) return;
    try {
      window.sessionStorage.removeItem(draftKey);
    } catch {
      // Nada que limpiar si el almacenamiento no está disponible.
    }
  }, [sent, draftKey]);

  const sendRequestedRef = useRef(false);
  const turnstileBoxRef = useRef<HTMLDivElement>(null);

  const retryTurnstile = () => {
    setTurnstileFailed(false);
    setTurnstileEpoch((epoch) => epoch + 1);
  };

  const serviceLabelKey: Record<ContactServiceValue, string> = {
    camaras: "contactPage.serviceCameras",
    alarmas: "contactPage.serviceAlarms",
    "control-acceso": "contactPage.serviceAccessControl",
    audio: "contactPage.serviceAudio",
    otro: "contactPage.serviceOther",
  };

  const validate = (): boolean => {
    const next: FieldErrors = {};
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
    if (!city.trim()) {
      next.city = t("servicePage.estimate.errors.cityRequired");
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const doSubmit = async () => {
    if (isSubmitting || sent) return;
    if (!validate()) return;
    if (!turnstileToken) {
      // Sin token no se pierde nada: aviso visible junto al widget,
      // reto relanzado y envío automático cuando el token llega.
      sendRequestedRef.current = true;
      setTurnstileNotice(true);
      turnstileRef.current?.reset();
      turnstileBoxRef.current?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
      return;
    }

    const serviceLabelEs =
      CONTACT_SERVICE_OPTIONS.find((o) => o.value === service)?.labelEs ??
      displayServiceName;
    const cleanCity = stripUnsafeChars(city);
    const cleanMessage = stripUnsafeChars(message);
    // Línea de detalle estructurada del servicio elegido: solo va lo
    // que el cliente llenó; si el bloque quedó vacío, no va línea.
    const detailLine =
      service === "camaras"
        ? composeCameraDetailLine(cameraDetail, "es")
        : service === "alarmas"
          ? composeAlarmDetailLine(alarmDetail, "es")
          : service === "control-acceso"
            ? composeAccessDetailLine(accessDetail, "es")
            : service === "audio"
              ? composeAudioDetailLine(audioDetail, "es")
              : null;
    const composedMessage = [
      `Solicitud de estimado gratis en sitio desde la página de ${serviceLabelEs}.`,
      `Ciudad: ${cleanCity}.`,
      ...(detailLine ? [detailLine] : []),
      cleanMessage
        ? `Mensaje del cliente: ${cleanMessage}`
        : "El cliente solicita agendar su visita de estimado gratuito.",
    ].join("\n");
    const subject =
      locale === "en"
        ? `Free estimate: ${t(serviceLabelKey[service])}`
        : `Estimado gratis: ${serviceLabelEs}`;

    setIsSubmitting(true);
    const result = await submitServiceLead(
      {
        name,
        email,
        phone,
        subject,
        service,
        propertyType,
        message: composedMessage,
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
    setSent(true);
    toast.success(t("contactPage.toastSent"));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void doSubmit();
  };

  // Envío diferido por la verificación: si el cliente tocó «enviar»
  // sin token y el reto resuelve después, la solicitud sale sola.
  const doSubmitRef = useRef(doSubmit);
  useEffect(() => {
    doSubmitRef.current = doSubmit;
  });
  useEffect(() => {
    if (turnstileToken && sendRequestedRef.current) {
      sendRequestedRef.current = false;
      void doSubmitRef.current();
    }
  }, [turnstileToken]);

  const fieldError = (field: keyof FieldErrors) =>
    errors[field] ? (
      <p className="text-sm text-destructive" role="alert">
        {errors[field]}
      </p>
    ) : null;

  return (
    <section
      id="estimado"
      aria-label={t("servicePage.estimate.title")}
      className={cn(
        "w-full scroll-mt-28 px-4 py-8 sm:px-6 lg:px-0 lg:py-10",
        className,
      )}
    >
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary/50 via-primary/20 to-secondary/40 p-px shadow-soft-lg">
        <div className="relative overflow-hidden rounded-[calc(1rem-1px)] bg-card/95 p-5 backdrop-blur-md sm:p-6 lg:p-8">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-primary/15 blur-3xl"
          />
          {sent ? (
            <div className="relative flex flex-col items-center py-6 text-center">
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/25">
                <CheckCircle2 className="h-7 w-7" strokeWidth={2} aria-hidden />
              </span>
              <h2
                className={cn(
                  inter.className,
                  "mt-4 text-xl font-bold text-foreground sm:text-2xl",
                )}
              >
                {t("servicePage.estimate.successTitle")}
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                {t("servicePage.estimate.successDescription")}
              </p>
            </div>
          ) : (
            <div className="relative grid gap-6 lg:grid-cols-[2fr_3fr] lg:gap-10">
              <div>
                <p className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-primary">
                  <CalendarCheck className="h-3.5 w-3.5" aria-hidden />
                  {t("servicePage.estimate.badge")}
                </p>
                <h2
                  className={cn(
                    inter.className,
                    "mt-3 text-xl font-bold leading-tight text-foreground sm:text-2xl",
                  )}
                >
                  {t("servicePage.estimate.title")}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                  {t("servicePage.estimate.description")}
                </p>
              </div>

              <form onSubmit={onSubmit} noValidate className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="estimate-name">
                      {t("servicePage.estimate.nameLabel")}
                      <span aria-hidden className="text-destructive"> *</span>
                    </Label>
                    <input
                      id="estimate-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={isSubmitting}
                      autoComplete="name"
                      maxLength={100}
                      className={cn(INPUT_CLASS, errors.name && ERROR_CLASS)}
                      placeholder={t("servicePage.estimate.namePlaceholder")}
                    />
                    {fieldError("name")}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="estimate-phone">
                      {t("servicePage.estimate.phoneLabel")}
                      <span aria-hidden className="text-destructive"> *</span>
                    </Label>
                    <input
                      id="estimate-phone"
                      type="tel"
                      inputMode="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      disabled={isSubmitting}
                      autoComplete="tel"
                      maxLength={40}
                      className={cn(INPUT_CLASS, errors.phone && ERROR_CLASS)}
                      placeholder={t("servicePage.estimate.phonePlaceholder")}
                    />
                    {fieldError("phone")}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="estimate-email">
                      {t("servicePage.estimate.emailLabel")}
                      <span aria-hidden className="text-destructive"> *</span>
                    </Label>
                    <input
                      id="estimate-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={isSubmitting}
                      autoComplete="email"
                      maxLength={160}
                      className={cn(INPUT_CLASS, errors.email && ERROR_CLASS)}
                      placeholder={t("servicePage.estimate.emailPlaceholder")}
                    />
                    {fieldError("email")}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="estimate-city">
                      {t("servicePage.estimate.cityLabel")}
                      <span aria-hidden className="text-destructive"> *</span>
                    </Label>
                    <input
                      id="estimate-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      disabled={isSubmitting}
                      autoComplete="address-level2"
                      maxLength={80}
                      className={cn(INPUT_CLASS, errors.city && ERROR_CLASS)}
                      placeholder={t("servicePage.estimate.cityPlaceholder")}
                    />
                    {fieldError("city")}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{t("servicePage.estimate.serviceLabel")}</Label>
                    {/* Botones táctiles como los de casa/negocio de al
                        lado (revisión UX 2026-12-16): mismo control
                        para el mismo tipo de dato, un toque y listo,
                        sin desplegable nativo. */}
                    <div className="grid grid-cols-2 gap-2">
                      {CONTACT_SERVICE_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setService(option.value)}
                          disabled={isSubmitting}
                          aria-pressed={service === option.value}
                          className={cn(
                            "h-11 rounded-xl border px-3 text-sm font-semibold transition",
                            service === option.value
                              ? "border-primary bg-primary/10 text-primary ring-1 ring-primary/30"
                              : "border-border/80 bg-white text-foreground hover:border-primary/40",
                          )}
                        >
                          {t(serviceLabelKey[option.value])}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>{t("servicePage.estimate.propertyLabel")}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          {
                            value: "residencial",
                            label: t("servicePage.estimate.propertyHome"),
                          },
                          {
                            value: "comercial",
                            label: t("servicePage.estimate.propertyBusiness"),
                          },
                        ] as const
                      ).map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setPropertyType(option.value)}
                          aria-pressed={propertyType === option.value}
                          className={cn(
                            "h-11 rounded-xl border px-3 text-sm font-semibold transition",
                            propertyType === option.value
                              ? "border-primary bg-primary/10 text-primary ring-1 ring-primary/30"
                              : "border-border/80 bg-white text-foreground hover:border-primary/40",
                          )}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Detalle por servicio (divulgación progresiva): solo
                    aparece el bloque del servicio seleccionado. */}
                {service === "camaras" ? (
                  <CameraDetailFields
                    value={cameraDetail}
                    onChange={setCameraDetail}
                  />
                ) : null}
                {service === "alarmas" ? (
                  <AlarmDetailFields
                    value={alarmDetail}
                    onChange={setAlarmDetail}
                  />
                ) : null}
                {service === "control-acceso" ? (
                  <AccessDetailFields
                    value={accessDetail}
                    onChange={setAccessDetail}
                  />
                ) : null}
                {service === "audio" ? (
                  <AudioSystemDetailFields
                    value={audioDetail}
                    onChange={setAudioDetail}
                  />
                ) : null}

                <div className="space-y-2">
                  <Label htmlFor="estimate-message">
                    {t("servicePage.estimate.messageLabel")}
                  </Label>
                  <textarea
                    id="estimate-message"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    disabled={isSubmitting}
                    maxLength={1200}
                    className={TEXTAREA_CLASS}
                    placeholder={t("servicePage.estimate.messagePlaceholder")}
                  />
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={smsConsent}
                    onChange={(e) => setSmsConsent(e.target.checked)}
                    disabled={isSubmitting}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-primary"
                  />
                  <span>{t("contactPage.smsConsentLabel")}</span>
                </label>

                <div ref={turnstileBoxRef}>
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
                      <p>
                        {t("servicePage.estimate.errors.turnstilePending")}
                      </p>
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

                <Button
                  type="submit"
                  className="h-11 w-full rounded-xl font-semibold sm:w-auto sm:px-8"
                  disabled={isSubmitting}
                  aria-busy={isSubmitting}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2
                        className="mr-2 h-4 w-4 shrink-0 animate-spin"
                        aria-hidden
                      />
                      {t("servicePage.estimate.sending")}
                    </>
                  ) : (
                    <>
                      <SendHorizontal className="mr-2 h-4 w-4" aria-hidden />
                      {t("servicePage.estimate.submit")}
                    </>
                  )}
                </Button>
              </form>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
