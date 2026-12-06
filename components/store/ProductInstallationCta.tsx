"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { CheckCircle2, MapPin, Wrench } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/utils/cn";
import {
  isFloridaZip,
  isKeyLargoZip,
  normalizeUsZip,
} from "@/lib/florida-zip";
import type { ProductInstallationInfo } from "@/lib/product-installation";

type ZipVerdict = "idle" | "invalid" | "florida" | "outside";

/**
 * El asunto del formulario de contacto solo admite letras, números,
 * espacios y puntuación básica (ver `isValidSubject` en
 * contact-requests.schema): el nombre del producto se limpia a ese
 * alfabeto para que el asunto precargado no falle la validación al
 * enviar, y se recorta al máximo del campo (100).
 */
function buildInstallSubject(prefix: string, name: string, sku: string): string {
  const raw = `${prefix} ${name} (${sku})`;
  const clean = raw
    .replace(/[^A-Za-zÁÉÍÓÚÜáéíóúüÑñ0-9 .,?!:;'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.slice(0, 100);
}

/**
 * Bloque «¿Lo quieres instalado?» de la ficha (revisión UX aprobada por
 * Jose el 2026-12-06). Solo se monta en productos instalables (criterio
 * en `lib/product-installation.ts`). El cliente escribe su ZIP: si es de
 * Florida se le ofrece pedir la instalación por el formulario de
 * contacto del sitio (el lead entra al CRM como los demás del sitio,
 * con el producto precargado en el asunto y el servicio preseleccionado);
 * si no es de Florida se le dice con claridad y se le recuerda que el
 * producto se envía a todo EE. UU. La instalación se cotiza aparte: el
 * bloque nunca promete precios de instalación.
 */
export function ProductInstallationCta({
  productName,
  productSku,
  installation,
  className,
}: {
  productName: string;
  productSku: string;
  installation: ProductInstallationInfo;
  className?: string;
}) {
  const { t } = useI18n();
  const [zip, setZip] = useState("");
  const [verdict, setVerdict] = useState<ZipVerdict>("idle");
  const [checkedZip, setCheckedZip] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeUsZip(zip);
    if (!normalized) {
      setVerdict("invalid");
      setCheckedZip(null);
      return;
    }
    setCheckedZip(normalized);
    setVerdict(isFloridaZip(normalized) ? "florida" : "outside");
  };

  const contactHref = `/contact?subject=${encodeURIComponent(
    buildInstallSubject(
      t("storefront.productDetail.installSubjectPrefix"),
      productName,
      productSku,
    ),
  )}&service=${installation.service}`;

  // Política de Jose para Key Largo: solo instalaciones de 8 cámaras en
  // adelante. La nota solo aplica a la familia de video (cámaras, kits y
  // grabadores), que es la que el formulario recoge como «camaras».
  const showKeyLargoNote =
    verdict === "florida" &&
    checkedZip !== null &&
    isKeyLargoZip(checkedZip) &&
    installation.service === "camaras";

  return (
    <section
      aria-label={t("storefront.productDetail.installTitle")}
      className={cn(
        "rounded-xl border border-border/70 bg-card/80 p-4 shadow-sm backdrop-blur-sm sm:p-5",
        className,
      )}
    >
      <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight text-foreground">
        <Wrench className="h-5 w-5 shrink-0 text-primary" strokeWidth={2} aria-hidden />
        {t("storefront.productDetail.installTitle")}
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
        {t("storefront.productDetail.installIntro")}
      </p>

      <form onSubmit={handleSubmit} className="mt-3" noValidate>
        <label
          htmlFor="install-zip"
          className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
        >
          {t("storefront.productDetail.installZipLabel")}
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="install-zip"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={10}
            value={zip}
            onChange={(event) => {
              setZip(event.target.value);
              if (verdict !== "idle") setVerdict("idle");
            }}
            placeholder={t("storefront.productDetail.installZipPlaceholder")}
            aria-invalid={verdict === "invalid" ? true : undefined}
            aria-describedby={verdict === "invalid" ? "install-zip-error" : undefined}
            className="h-11 w-full min-w-0 flex-1 rounded-xl border border-border/80 bg-white px-3 py-2.5 text-sm shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 placeholder:text-muted-foreground/70"
          />
          <Button type="submit" className="h-11 shrink-0 rounded-xl px-5">
            {t("storefront.productDetail.installCheck")}
          </Button>
        </div>
        {verdict === "invalid" ? (
          <p id="install-zip-error" role="alert" className="mt-1.5 text-xs text-destructive">
            {t("storefront.productDetail.installZipInvalid")}
          </p>
        ) : null}
      </form>

      {verdict === "florida" ? (
        <div className="mt-3 rounded-xl border border-primary/25 bg-primary/[0.05] px-3.5 py-3">
          <p className="flex items-start gap-2 text-sm leading-relaxed text-foreground">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              strokeWidth={2}
              aria-hidden
            />
            <span>{t("storefront.productDetail.installAvailable")}</span>
          </p>
          {showKeyLargoNote ? (
            <p className="mt-1.5 pl-6 text-sm leading-relaxed text-muted-foreground">
              {t("storefront.productDetail.installKeyLargoNote")}
            </p>
          ) : null}
          <Link
            href={contactHref}
            className={cn(
              buttonVariants(),
              "mt-3 h-11 w-full rounded-xl sm:w-auto sm:px-6",
            )}
          >
            {t("storefront.productDetail.installRequestCta")}
          </Link>
        </div>
      ) : null}

      {verdict === "outside" ? (
        <div className="mt-3 rounded-xl border border-border/70 bg-muted/40 px-3.5 py-3">
          <p className="flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
            <MapPin
              className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
              strokeWidth={2}
              aria-hidden
            />
            <span>{t("storefront.productDetail.installNotAvailable")}</span>
          </p>
        </div>
      ) : null}
    </section>
  );
}
