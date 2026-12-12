"use client";

/**
 * Bloque de reseñas de Judge.me en la ficha de producto (integración
 * headless, 2026-12-12). Los datos llegan resueltos del servidor
 * (`getJudgemeProductReviews`); este componente solo pinta y envía el
 * formulario a `/api/judgeme/reviews`, que reenvía a la API oficial.
 *
 * Reglas del bloque:
 * - Con reseñas reales: estrellas con el promedio, conteo y la lista.
 * - Con 0 reseñas: una línea sobria que invita a ser el primero, sin
 *   caja vacía y sin estrellas (no se finge ninguna valoración).
 * - Sin id de Shopify para el SKU no se pinta nada: no habría forma de
 *   asociar ni la lectura ni el envío.
 * - El envío lo confirma el cliente desde el correo de verificación de
 *   Judge.me antes de publicarse; el mensaje de gracias lo dice tal cual.
 */
import { useI18n } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { ButtonPending } from "@/components/ui/button-pending";
import type {
  JudgemeProductReviews,
  JudgemeReview,
} from "@/lib/judgeme/types";
import { cn } from "@/utils/cn";
import { BadgeCheck, Star, UserRound } from "lucide-react";
import { useState } from "react";
import { JudgemeStars } from "./JudgemeStars";

function formatReviewDate(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

function ReviewItem({
  review,
  locale,
  verifiedLabel,
}: {
  review: JudgemeReview;
  locale: string;
  verifiedLabel: string;
}) {
  const date = formatReviewDate(review.createdAt, locale);
  return (
    <li className="rounded-lg border border-border/60 bg-background/60 p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <JudgemeStars average={review.rating} size={15} />
        {review.verified ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
            <BadgeCheck className="h-3.5 w-3.5" aria-hidden />
            {verifiedLabel}
          </span>
        ) : null}
        {date ? (
          <span className="text-xs text-muted-foreground">{date}</span>
        ) : null}
      </div>
      {review.title ? (
        <p className="mt-2.5 text-sm font-semibold text-foreground">
          {review.title}
        </p>
      ) : null}
      {review.body ? (
        <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
          {review.body}
        </p>
      ) : null}
      {review.author ? (
        <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
          <UserRound className="h-4 w-4 text-primary/85" aria-hidden />
          {review.author}
        </p>
      ) : null}
    </li>
  );
}

const inputClassName =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30";

export function JudgemeReviewsSection({
  data,
  shopifyProductId,
  sku,
}: {
  /** null = Judge.me no respondió; el bloque invita sin afirmar conteos. */
  data: JudgemeProductReviews | null;
  shopifyProductId: number | null;
  sku: string;
}) {
  const { t, locale } = useI18n();
  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(false);

  if (!shopifyProductId) return null;

  const count = data?.count ?? 0;
  const hasReviews = Boolean(data && count > 0);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setError(false);
    try {
      const res = await fetch("/api/judgeme/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku,
          name: name.trim(),
          email: email.trim(),
          rating,
          title: title.trim(),
          body: body.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
      } | null;
      if (res.ok && json?.ok) {
        setSubmitted(true);
        setFormOpen(false);
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="mt-10 rounded-xl border border-border/70 bg-card/80 p-4 shadow-sm sm:p-6">
      <div className="flex flex-col gap-4 border-b border-border/60 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            {t("storefront.productDetail.judgemeTitle")}
          </h2>
          {hasReviews && data ? (
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <JudgemeStars
                average={data.average}
                size={16}
                ariaLabel={t("storefront.productDetail.starsAria").replace(
                  "{n}",
                  data.average.toFixed(1),
                )}
              />
              <span className="font-semibold text-foreground">
                {data.average.toFixed(1)}
              </span>
              <span>
                {count === 1
                  ? t("storefront.productDetail.judgemeBasedOnOne")
                  : t("storefront.productDetail.judgemeBasedOn").replace(
                      "{n}",
                      String(count),
                    )}
              </span>
            </p>
          ) : data ? (
            <p className="text-sm text-muted-foreground">
              {t("storefront.productDetail.judgemeBeFirst")}
            </p>
          ) : null}
        </div>
        {!formOpen && !submitted ? (
          <Button
            size="lg"
            className="h-11 w-full rounded-xl px-6 sm:w-auto"
            onClick={() => setFormOpen(true)}
          >
            {t("storefront.productDetail.writeReview")}
          </Button>
        ) : null}
      </div>

      {hasReviews && data ? (
        <ul className="mt-5 space-y-3">
          {data.reviews.map((review, index) => (
            <ReviewItem
              key={review.id ?? `judgeme-${index}`}
              review={review}
              locale={locale}
              verifiedLabel={t("storefront.productDetail.judgemeVerified")}
            />
          ))}
        </ul>
      ) : null}

      {submitted ? (
        <p className="mt-5 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm leading-relaxed text-foreground">
          {t("storefront.productDetail.judgemeThanks")}
        </p>
      ) : null}

      {formOpen ? (
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              {t("storefront.productDetail.judgemeRating")}
            </span>
            <div
              className="flex gap-1"
              role="radiogroup"
              aria-label={t("storefront.productDetail.judgemeRating")}
              onMouseLeave={() => setHoverRating(0)}
            >
              {[1, 2, 3, 4, 5].map((value) => {
                const active = (hoverRating || rating) >= value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={rating === value}
                    aria-label={t(
                      "storefront.productDetail.judgemeRatingAria",
                    ).replace("{n}", String(value))}
                    className="p-0.5"
                    onMouseEnter={() => setHoverRating(value)}
                    onClick={() => setRating(value)}
                  >
                    <Star
                      className={cn(
                        "h-7 w-7",
                        active
                          ? "fill-primary text-primary"
                          : "fill-muted text-muted-foreground/40",
                      )}
                      strokeWidth={1.5}
                    />
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-foreground">
                {t("storefront.productDetail.reviewFormName")}
              </span>
              <input
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t(
                  "storefront.productDetail.reviewFormNamePlaceholder",
                )}
                className={inputClassName}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-foreground">
                {t("storefront.productDetail.judgemeEmail")}
              </span>
              <input
                required
                type="email"
                maxLength={200}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t(
                  "storefront.productDetail.reviewFormEmailPlaceholder",
                )}
                className={inputClassName}
              />
            </label>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              {t("storefront.productDetail.judgemeTitleField")}
            </span>
            <input
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("storefront.productDetail.judgemeTitlePlaceholder")}
              className={inputClassName}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              {t("storefront.productDetail.judgemeBodyField")}
            </span>
            <textarea
              required
              rows={4}
              maxLength={4000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t("storefront.productDetail.judgemeBodyPlaceholder")}
              className={cn(inputClassName, "resize-y")}
            />
          </label>
          {error ? (
            <p className="text-sm font-medium text-destructive">
              {t("storefront.productDetail.judgemeError")}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <ButtonPending
              type="submit"
              pending={sending}
              pendingLabel={t("storefront.productDetail.reviewSending")}
              className="h-11 rounded-xl px-6"
            >
              {t("storefront.productDetail.reviewSubmit")}
            </ButtonPending>
            <Button
              type="button"
              variant="outline"
              disabled={sending}
              className="h-11 rounded-xl px-6"
              onClick={() => setFormOpen(false)}
            >
              {t("storefront.productDetail.reviewCancel")}
            </Button>
          </div>
        </form>
      ) : null}

      <p className="mt-5 text-xs text-muted-foreground">
        {t("storefront.productDetail.judgemePoweredBy")}
      </p>
    </section>
  );
}
