"use client";

import type { ReactNode } from "react";
import { BellRing, KeyRound, Video } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { inter } from "@/lib/fonts/inter";
import { cn } from "@/utils/cn";
import {
  AUDIO_VALUES,
  COUNT_NUMBERS,
  MEGAPIXEL_NOT_SURE,
  MEGAPIXEL_VALUES,
  MORE_THAN_16,
  NOT_SURE_COUNT,
  type AccessDetail,
  type AlarmDetail,
  type CameraDetail,
} from "@/components/services/service-detail-options";

/**
 * Bloques de detalle por servicio (cámaras, alarma, control de acceso)
 * compartidos por el formulario de estimado y por el paso de tamaño
 * del cotizador «Arma tu sistema»: mismos controles en ambos canales
 * (orden y diseño de Jose, 2026-12-16).
 *
 * Pensado para tocar con el dedo (revisión UX de Jose, 2026-12-16
 * 18:44): las cantidades son números EXACTOS 0 a 16 en una fila de
 * chips de al menos 44 px (nada de bandas: si el cliente quiere 6,
 * marca el 6), con «Más de 16» y «No sé la cantidad» como opciones
 * APARTE de la fila. Un toque por decisión, selección única, y tocar
 * de nuevo la opción elegida la quita.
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

const NUMBER_CHIP_CLASS = (selected: boolean) =>
  cn(
    "flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border px-2 text-sm font-semibold transition",
    selected
      ? "border-primary bg-primary text-primary-foreground"
      : "border-border/80 bg-white text-foreground hover:border-primary/40",
  );

/**
 * Selector de cantidad EXACTA con «toque de nuevo para quitar»
 * (salida fácil): fila de números 0 a 16 y, apartadas de la fila con
 * su propia línea, las salidas «Más de 16» y «No sé la cantidad».
 */
function CountChips({
  value,
  onChange,
  includeNotSure,
  notSureLabel,
  moreLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  includeNotSure: boolean;
  notSureLabel: string;
  moreLabel: string;
}) {
  const toggle = (v: string) => onChange(value === v ? "" : v);
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {COUNT_NUMBERS.map((n) => {
          const v = String(n);
          return (
            <button
              key={v}
              type="button"
              onClick={() => toggle(v)}
              aria-pressed={value === v}
              className={NUMBER_CHIP_CLASS(value === v)}
            >
              {n}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 border-t border-primary/15 pt-3">
        <button
          type="button"
          onClick={() => toggle(MORE_THAN_16)}
          aria-pressed={value === MORE_THAN_16}
          className={CHIP_CLASS(value === MORE_THAN_16)}
        >
          {moreLabel}
        </button>
        {includeNotSure ? (
          <button
            type="button"
            onClick={() => toggle(NOT_SURE_COUNT)}
            aria-pressed={value === NOT_SURE_COUNT}
            className={CHIP_CLASS(value === NOT_SURE_COUNT)}
          >
            {notSureLabel}
          </button>
        ) : null}
      </div>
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
  const moreLabel = t("servicePage.estimate.details.moreThan16Label");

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
        <CountChips
          value={value.exterior}
          onChange={(v) => set({ exterior: v })}
          includeNotSure={false}
          notSureLabel=""
          moreLabel={moreLabel}
        />
      </ChipGroup>
      <ChipGroup label={t("servicePage.estimate.details.interiorLabel")}>
        <CountChips
          value={value.interior}
          onChange={(v) => set({ interior: v })}
          includeNotSure={false}
          notSureLabel=""
          moreLabel={moreLabel}
        />
      </ChipGroup>
      <ChipGroup label={t("servicePage.estimate.details.megapixelsLabel")}>
        {MEGAPIXEL_VALUES.map((mp) => (
          <button
            key={mp}
            type="button"
            onClick={() => set({ megapixels: mp })}
            aria-pressed={value.megapixels === mp}
            className={CHIP_CLASS(value.megapixels === mp)}
          >
            {mp === "4K" ? "4K" : `${mp} MP`}
          </button>
        ))}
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
  const moreLabel = t("servicePage.estimate.details.moreThan16Label");

  return (
    <DetailBlock
      icon={BellRing}
      title={t("servicePage.estimate.details.alarmsTitle")}
      hint={t("servicePage.estimate.details.hint")}
    >
      {ALARM_FIELDS.map(({ field, labelKey }) => (
        <ChipGroup key={field} label={t(labelKey)}>
          <CountChips
            value={value[field]}
            onChange={(v) => set({ [field]: v } as Partial<AlarmDetail>)}
            includeNotSure
            notSureLabel={notSureLabel}
            moreLabel={moreLabel}
          />
        </ChipGroup>
      ))}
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
        <CountChips
          value={value.doors}
          onChange={(v) => onChange({ doors: v })}
          includeNotSure
          notSureLabel={t("servicePage.estimate.details.notSureCount")}
          moreLabel={t("servicePage.estimate.details.moreThan16Label")}
        />
      </ChipGroup>
    </DetailBlock>
  );
}
