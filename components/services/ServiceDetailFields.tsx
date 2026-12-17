"use client";

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { BellRing, KeyRound, Minus, Plus, Speaker, Video } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import {
  AUDIO_AREA_VALUES,
  AUDIO_PHONE_VALUES,
  AUDIO_PURPOSE_VALUES,
  AUDIO_VALUES,
  COUNT_MAX,
  MEGAPIXEL_NOT_SURE,
  MEGAPIXEL_VALUES,
  megapixelLabel,
  MORE_THAN_16,
  NOT_SURE_COUNT,
  type AccessDetail,
  type AlarmDetail,
  type AudioSystemDetail,
  type CameraDetail,
} from "@/components/services/service-detail-options";

/**
 * Bloques de detalle por servicio (cámaras, alarma, control de acceso)
 * compartidos por el formulario de estimado y por el paso de tamaño
 * del cotizador «Arma tu sistema»: mismos controles en ambos canales
 * (orden y diseño de Jose, 2026-12-16).
 *
 * Las cantidades van en un CONTADOR táctil grande (rediseño de Jose,
 * 2026-12-16 19:22: fuera las «bolitas» de números): botón «−» grande,
 * el número en grande en el centro y botón «+» grande, de 0 a 99, un
 * toque por unidad. Pensado para quien no sabe usar aplicaciones:
 * imposible marcar otra cosa que el número exacto que se ve, y ese
 * número exacto es el que llega en el lead. Sin tocar, el campo queda
 * vacío y se omite; en alarma y acceso, «No sé la cantidad» sigue
 * como pastilla aparte.
 *
 * Divulgación progresiva: el bloque solo se renderiza cuando su
 * servicio está seleccionado. Todo es opcional y con salida fácil:
 * megapíxeles y audio traen su «No sé» para enviar igual sin saber
 * el dato.
 */

const CHIP_CLASS = (selected: boolean) =>
  cn(
    "min-h-[44px] rounded-full border px-4 py-2.5 text-sm font-semibold transition",
    selected
      ? "border-primary bg-primary text-primary-foreground"
      : "border-border/80 bg-white text-foreground hover:border-primary/40",
  );

function ChipGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function DetailBlock({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-4 rounded-2xl border border-primary/25 bg-primary/[0.04] p-4 sm:p-5">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/20">
          <Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
        </span>
        <div className="min-w-0">
          <p
            className={cn(inter.className, "text-sm font-bold text-foreground")}
          >
            {title}
          </p>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

const STEPPER_BUTTON_CLASS = (disabled: boolean) =>
  cn(
    "flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border text-primary transition",
    disabled
      ? "cursor-not-allowed border-border/60 bg-muted/40 text-muted-foreground opacity-50"
      : "border-primary/40 bg-primary/[0.06] hover:border-primary hover:bg-primary/10 active:bg-primary/15",
  );

/**
 * Contador de cantidad EXACTA (rediseño de Jose, 2026-12-16 19:22:
 * nada de «bolitas»): pastilla ancha con botón «−» grande a la
 * izquierda, el número en grande en el centro y botón «+» grande a
 * la derecha. Un toque suma o resta 1, de 0 a 99, así que ya no
 * existe la opción aparte «Más de 16»: el cliente sigue tocando +
 * y el número exacto llega en el lead.
 *
 * Estados: sin tocar muestra «–» atenuado y el campo queda vacío
 * (se omite del lead, como siempre); el primer toque lleva a 0 con
 * «−» o a 1 con «+». Con «No sé la cantidad» marcado (alarma y
 * acceso), el contador se atenúa y tocar cualquiera de sus botones
 * lo desmarca y empieza a contar.
 *
 * El número central TAMBIÉN se puede escribir a mano (Jose,
 * 2026-12-16 19:37: «colocar el número manual, si la persona no
 * quiere dar 20 veces más»): es un campo editable con el mismo
 * aspecto del número (grande, azul, centrado, sin caja de
 * formulario), teclado numérico en móvil. Solo acepta dígitos y
 * al confirmar (salir del campo o Enter) se ajusta al rango
 * 0–99; si queda vacío o inválido, vuelve al valor anterior (o a
 * «sin tocar»). Escribir en el campo desmarca «No sé la cantidad»
 * igual que tocar +/−, y el valor que llega al lead es el número
 * exacto, venga de los botones o del teclado.
 */
export function CountStepper({
  value,
  onChange,
  includeNotSure,
  notSureLabel,
  lessLabel,
  moreLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  includeNotSure: boolean;
  notSureLabel: string;
  lessLabel: string;
  moreLabel: string;
}) {
  const { t } = useI18n();
  // Borrador mientras el cliente escribe el número a mano; null = no
  // está editando y se muestra el valor confirmado.
  const [draft, setDraft] = useState<string | null>(null);
  // Escape cancela la edición: el blur que sigue no debe confirmar.
  const cancelNextCommit = useRef(false);
  const isNotSure = value === NOT_SURE_COUNT;
  // Un valor heredado «17+» se lee como 17 para poder seguir contando.
  const numeric =
    value === "" || isNotSure
      ? null
      : value === MORE_THAN_16
        ? 17
        : Number(value);
  const decrease = () => {
    if (numeric === null) onChange("0");
    else if (numeric > 0) onChange(String(numeric - 1));
  };
  const increase = () => {
    if (numeric === null) onChange("1");
    else if (numeric < COUNT_MAX) onChange(String(numeric + 1));
  };
  const startEditing = (selectAll: boolean) => (e: React.FocusEvent<HTMLInputElement>) => {
    // Escribir desmarca «No sé la cantidad», igual que tocar +/−.
    if (isNotSure) onChange("");
    setDraft(numeric === null ? "" : String(numeric));
    if (selectAll) e.target.select();
  };
  const handleDraftChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Solo dígitos (máx. 3 caracteres; el rango se ajusta al confirmar).
    setDraft(e.target.value.replace(/\D/g, "").slice(0, 3));
  };
  const commitDraft = () => {
    if (draft === null) return;
    setDraft(null);
    if (cancelNextCommit.current) {
      cancelNextCommit.current = false;
      return; // edición cancelada con Escape: vuelve al valor anterior
    }
    if (draft === "") return; // vacío al salir: vuelve al valor anterior
    const parsed = Number(draft);
    if (Number.isNaN(parsed)) return; // inválido: vuelve al valor anterior
    const clamped = Math.min(COUNT_MAX, Math.max(0, parsed));
    if (clamped !== numeric) onChange(String(clamped));
  };
  return (
    <div>
      <div
        className={cn(
          "flex w-full max-w-[340px] items-center gap-2 rounded-2xl border border-border/80 bg-white p-1.5 transition",
          isNotSure && "opacity-50",
        )}
      >
        <button
          type="button"
          onClick={decrease}
          disabled={numeric === 0}
          aria-label={lessLabel}
          className={STEPPER_BUTTON_CLASS(numeric === 0)}
        >
          <Minus className="h-6 w-6" strokeWidth={2.5} aria-hidden />
        </button>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="done"
          autoComplete="off"
          aria-label={t("servicePage.estimate.details.countLabel")}
          value={draft !== null ? draft : numeric === null ? "" : String(numeric)}
          placeholder="–"
          onFocus={startEditing(true)}
          onChange={handleDraftChange}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              cancelNextCommit.current = true;
              e.currentTarget.blur();
            }
          }}
          className={cn(
            "min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 text-center text-[28px] font-bold tabular-nums leading-none outline-none",
            "placeholder:font-bold placeholder:text-muted-foreground/60",
            "focus:ring-0",
            numeric === null && draft === null
              ? "text-muted-foreground/60"
              : "text-primary",
          )}
        />
        <button
          type="button"
          onClick={increase}
          disabled={numeric === COUNT_MAX}
          aria-label={moreLabel}
          className={STEPPER_BUTTON_CLASS(numeric === COUNT_MAX)}
        >
          <Plus className="h-6 w-6" strokeWidth={2.5} aria-hidden />
        </button>
      </div>
      {includeNotSure ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => onChange(isNotSure ? "" : NOT_SURE_COUNT)}
            aria-pressed={isNotSure}
            className={CHIP_CLASS(isNotSure)}
          >
            {notSureLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function CameraDetailFields({
  value,
  onChange,
}: {
  value: CameraDetail;
  onChange: (next: CameraDetail) => void;
}) {
  const { t } = useI18n();
  const set = (patch: Partial<CameraDetail>) => onChange({ ...value, ...patch });
  const lessLabel = t("servicePage.estimate.details.lessLabel");
  const moreLabel = t("servicePage.estimate.details.moreLabel");

  const audioLabel = (v: string) =>
    v === "escuchar"
      ? t("servicePage.estimate.details.audioListen")
      : v === "dosvias"
        ? t("servicePage.estimate.details.audioTwoWay")
        : v === "no"
          ? t("servicePage.estimate.details.audioNo")
          : t("servicePage.estimate.details.audioNotSure");

  return (
    <DetailBlock
      icon={Video}
      title={t("servicePage.estimate.details.camerasTitle")}
      hint={t("servicePage.estimate.details.hint")}
    >
      <ChipGroup label={t("servicePage.estimate.details.exteriorLabel")}>
        <CountStepper
          value={value.exterior}
          onChange={(v) => set({ exterior: v })}
          includeNotSure={false}
          notSureLabel=""
          lessLabel={lessLabel}
          moreLabel={moreLabel}
        />
      </ChipGroup>
      <ChipGroup label={t("servicePage.estimate.details.interiorLabel")}>
        <CountStepper
          value={value.interior}
          onChange={(v) => set({ interior: v })}
          includeNotSure={false}
          notSureLabel=""
          lessLabel={lessLabel}
          moreLabel={moreLabel}
        />
      </ChipGroup>
      <ChipGroup label={t("servicePage.estimate.details.megapixelsLabel")}>
        {MEGAPIXEL_VALUES.map((mp) => {
          // El valor heredado «4K» selecciona la opción combinada «8».
          const selected =
            value.megapixels === mp ||
            (mp === "8" && value.megapixels === "4K");
          return (
            <button
              key={mp}
              type="button"
              onClick={() => set({ megapixels: mp })}
              aria-pressed={selected}
              className={CHIP_CLASS(selected)}
            >
              {megapixelLabel(mp)}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => set({ megapixels: MEGAPIXEL_NOT_SURE })}
          aria-pressed={value.megapixels === MEGAPIXEL_NOT_SURE}
          className={CHIP_CLASS(value.megapixels === MEGAPIXEL_NOT_SURE)}
        >
          {t("servicePage.estimate.details.megapixelsNotSure")}
        </button>
      </ChipGroup>
      <ChipGroup label={t("servicePage.estimate.details.audioLabel")}>
        {AUDIO_VALUES.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => set({ audio: value.audio === v ? "" : v })}
            aria-pressed={value.audio === v}
            className={CHIP_CLASS(value.audio === v)}
          >
            {audioLabel(v)}
          </button>
        ))}
      </ChipGroup>
    </DetailBlock>
  );
}

/**
 * Componentes principales de la alarma (orden de Jose, 2026-12-16
 * 18:40, corregida 18:42): guiado por el catálogo de Ajax, solo los
 * principales, sin modelo ni tecnicismos; sin controles remotos, con
 * teclado y sirenas separadas en interior y exterior. El orden aquí
 * es el orden en pantalla y el mismo de la línea del lead
 * (ALARM_COMPONENT_LABELS).
 */
const ALARM_FIELDS: { field: keyof AlarmDetail; labelKey: string }[] = [
  { field: "contacts", labelKey: "servicePage.estimate.details.contactsLabel" },
  { field: "motion", labelKey: "servicePage.estimate.details.motionLabel" },
  { field: "smoke", labelKey: "servicePage.estimate.details.smokeLabel" },
  { field: "flood", labelKey: "servicePage.estimate.details.floodLabel" },
  { field: "glass", labelKey: "servicePage.estimate.details.glassLabel" },
  { field: "keypad", labelKey: "servicePage.estimate.details.keypadLabel" },
  { field: "sirenIndoor", labelKey: "servicePage.estimate.details.sirenIndoorLabel" },
  { field: "sirenOutdoor", labelKey: "servicePage.estimate.details.sirenOutdoorLabel" },
];

export function AlarmDetailFields({
  value,
  onChange,
}: {
  value: AlarmDetail;
  onChange: (next: AlarmDetail) => void;
}) {
  const { t } = useI18n();
  const set = (patch: Partial<AlarmDetail>) => onChange({ ...value, ...patch });
  const notSureLabel = t("servicePage.estimate.details.notSureCount");
  const lessLabel = t("servicePage.estimate.details.lessLabel");
  const moreLabel = t("servicePage.estimate.details.moreLabel");

  return (
    <DetailBlock
      icon={BellRing}
      title={t("servicePage.estimate.details.alarmsTitle")}
      hint={t("servicePage.estimate.details.hint")}
    >
      {ALARM_FIELDS.map(({ field, labelKey }) => (
        <ChipGroup key={field} label={t(labelKey)}>
          <CountStepper
            value={value[field]}
            onChange={(v) => set({ [field]: v } as Partial<AlarmDetail>)}
            includeNotSure
            notSureLabel={notSureLabel}
            lessLabel={lessLabel}
            moreLabel={moreLabel}
          />
        </ChipGroup>
      ))}
    </DetailBlock>
  );
}

/**
 * Detalle de SISTEMAS DE AUDIO (servicio nuevo, Jose 2026-12-16
 * 19:49): cuántas bocinas con el mismo contador de siempre, áreas,
 * uso principal y control desde el teléfono. Todo opcional y con
 * su «no sé» donde el cliente puede no saber el dato.
 */
export function AudioSystemDetailFields({
  value,
  onChange,
}: {
  value: AudioSystemDetail;
  onChange: (next: AudioSystemDetail) => void;
}) {
  const { t } = useI18n();
  const set = (patch: Partial<AudioSystemDetail>) =>
    onChange({ ...value, ...patch });

  const areaLabel = (v: string) =>
    v === "interior"
      ? t("servicePage.estimate.details.audioAreaInterior")
      : v === "exterior"
        ? t("servicePage.estimate.details.audioAreaExterior")
        : t("servicePage.estimate.details.audioAreaBoth");
  const purposeLabel = (v: string) =>
    v === "musica"
      ? t("servicePage.estimate.details.audioPurposeMusic")
      : v === "voceo"
        ? t("servicePage.estimate.details.audioPurposePaging")
        : t("servicePage.estimate.details.audioPurposeBoth");
  const phoneLabel = (v: string) =>
    v === "si"
      ? t("servicePage.estimate.details.audioPhoneYes")
      : v === "no"
        ? t("servicePage.estimate.details.audioPhoneNo")
        : t("servicePage.estimate.details.audioPhoneNotSure");

  return (
    <DetailBlock
      icon={Speaker}
      title={t("servicePage.estimate.details.audioSystemTitle")}
      hint={t("servicePage.estimate.details.hint")}
    >
      <ChipGroup label={t("servicePage.estimate.details.speakersLabel")}>
        <CountStepper
          value={value.speakers}
          onChange={(v) => set({ speakers: v })}
          includeNotSure
          notSureLabel={t("servicePage.estimate.details.notSureCount")}
          lessLabel={t("servicePage.estimate.details.lessLabel")}
          moreLabel={t("servicePage.estimate.details.moreLabel")}
        />
      </ChipGroup>
      <ChipGroup label={t("servicePage.estimate.details.audioAreasLabel")}>
        {AUDIO_AREA_VALUES.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => set({ areas: value.areas === v ? "" : v })}
            aria-pressed={value.areas === v}
            className={CHIP_CLASS(value.areas === v)}
          >
            {areaLabel(v)}
          </button>
        ))}
      </ChipGroup>
      <ChipGroup label={t("servicePage.estimate.details.audioPurposeLabel")}>
        {AUDIO_PURPOSE_VALUES.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => set({ purpose: value.purpose === v ? "" : v })}
            aria-pressed={value.purpose === v}
            className={CHIP_CLASS(value.purpose === v)}
          >
            {purposeLabel(v)}
          </button>
        ))}
      </ChipGroup>
      <ChipGroup label={t("servicePage.estimate.details.audioPhoneLabel")}>
        {AUDIO_PHONE_VALUES.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() =>
              set({ phoneControl: value.phoneControl === v ? "" : v })
            }
            aria-pressed={value.phoneControl === v}
            className={CHIP_CLASS(value.phoneControl === v)}
          >
            {phoneLabel(v)}
          </button>
        ))}
      </ChipGroup>
    </DetailBlock>
  );
}

export function AccessDetailFields({
  value,
  onChange,
}: {
  value: AccessDetail;
  onChange: (next: AccessDetail) => void;
}) {
  const { t } = useI18n();

  return (
    <DetailBlock
      icon={KeyRound}
      title={t("servicePage.estimate.details.accessTitle")}
      hint={t("servicePage.estimate.details.hint")}
    >
      <ChipGroup label={t("servicePage.estimate.details.doorsLabel")}>
        <CountStepper
          value={value.doors}
          onChange={(v) => onChange({ doors: v })}
          includeNotSure
          notSureLabel={t("servicePage.estimate.details.notSureCount")}
          lessLabel={t("servicePage.estimate.details.lessLabel")}
          moreLabel={t("servicePage.estimate.details.moreLabel")}
        />
      </ChipGroup>
    </DetailBlock>
  );
}
