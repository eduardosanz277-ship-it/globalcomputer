"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Camera,
  ChevronDown,
  ImagePlus,
  Loader2,
  UploadCloud,
} from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { formatUsd } from "@/components/store/store-cart-format";
import { appendPhotoWithCenterCrops } from "@/lib/chat/image-variants";

/**
 * Búsqueda por foto: el cliente toma la foto con la cámara o la sube de
 * la galería, y recibe TODAS las coincidencias del catálogo por encima
 * del umbral, ordenadas por parecido, con «ver más» si la lista es larga.
 * La foto no se guarda ni se publica: solo viaja al endpoint y se olvida.
 */

type ImageResultCard = {
  id: string;
  name: string;
  sku: string;
  brand: string;
  price: number;
  url: string;
  imageUrl: string | null;
  similarity: number | null;
  highlights: string[];
};

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PAGE_PREVIEW = 12;

export function ImageSearchClient() {
  const { t } = useI18n();
  const [preview, setPreview] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<ImageResultCard[] | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  // Al empezar la búsqueda, la foto con su indicador de «buscando» debe
  // quedar a la vista sin que el cliente tenga que bajar la página: en el
  // teléfono la caja de subida ocupa casi toda la pantalla y cualquier
  // aviso debajo de ella nace fuera de pantalla.
  useEffect(() => {
    if (searching) {
      previewRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [searching]);

  // Al llegar los resultados, bajar hasta el inicio de la lista.
  useEffect(() => {
    if (results && !searching) {
      resultsRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [results, searching]);

  const runSearch = async (file: File) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError(t("storefront.imageSearch.errorType"));
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError(t("storefront.imageSearch.errorTooBig"));
      return;
    }
    setError(null);
    setResults(null);
    setQuestion(null);
    setExpanded(false);
    setPreview(URL.createObjectURL(file));
    setSearching(true);
    try {
      const form = new FormData();
      await appendPhotoWithCenterCrops(form, file);
      const response = await fetch("/api/image-search", {
        method: "POST",
        body: form,
      });
      const data = (await response.json().catch(() => ({}))) as {
        results?: ImageResultCard[];
        distinguishingQuestion?: string | null;
        error?: string;
      };
      if (!response.ok) {
        setError(data.error ?? t("storefront.imageSearch.errorGeneric"));
        return;
      }
      setResults(data.results ?? []);
      setQuestion(data.distinguishingQuestion ?? null);
    } catch {
      setError(t("storefront.imageSearch.errorGeneric"));
    } finally {
      setSearching(false);
    }
  };

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void runSearch(file);
  };

  const visible = results
    ? expanded
      ? results
      : results.slice(0, PAGE_PREVIEW)
    : [];

  return (
    <div>
      <div className="rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-6 text-center sm:py-8">
        {preview ? (
          <div ref={previewRef} className="relative mx-auto mb-4 w-fit">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview}
              alt=""
              className="max-h-48 w-auto rounded-xl object-cover shadow"
            />
            {searching ? (
              <div
                role="status"
                className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 rounded-b-xl bg-background/90 px-3 py-2 text-sm font-medium text-foreground"
              >
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {t("storefront.imageSearch.searching")}
              </div>
            ) : null}
          </div>
        ) : (
          <UploadCloud
            className="mx-auto mb-3 h-10 w-10 text-muted-foreground"
            aria-hidden
          />
        )}
        <div className="flex flex-col items-center justify-center gap-2 sm:flex-row">
          <button
            type="button"
            disabled={searching}
            onClick={() => cameraInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <Camera className="h-5 w-5" aria-hidden />
            {t("storefront.imageSearch.takePhoto")}
          </button>
          <span className="text-xs text-muted-foreground">
            {t("storefront.imageSearch.orText")}
          </span>
          <button
            type="button"
            disabled={searching}
            onClick={() => galleryInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-border bg-background px-5 py-2.5 text-sm font-semibold text-foreground transition hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <ImagePlus className="h-5 w-5" aria-hidden />
            {t("storefront.imageSearch.fromGallery")}
          </button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {t("storefront.imageSearch.uploadHint")}
        </p>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          disabled={searching}
          onChange={handleFile}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          disabled={searching}
          onChange={handleFile}
        />
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-6 rounded-xl border border-border bg-card px-4 py-5 text-center text-sm text-muted-foreground"
        >
          {error}
        </div>
      ) : null}

      {results && !searching ? (
        <div ref={resultsRef} className="mt-8 scroll-mt-24">
          <h2 className="text-lg font-bold text-foreground">
            {t("storefront.imageSearch.resultsTitle")}
          </h2>
          {results.length > 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {results.length}{" "}
              {t("storefront.imageSearch.resultsCountSuffix")}
            </p>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">
              {t("storefront.imageSearch.noResults")}
            </p>
          )}
          {question ? (
            <p className="mt-3 rounded-xl bg-primary/[0.07] px-4 py-3 text-sm font-medium text-foreground">
              {question}
            </p>
          ) : null}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {visible.map((card) => (
              <Link
                key={card.id}
                href={card.url}
                className="group overflow-hidden rounded-2xl border border-border bg-card transition hover:border-primary/40"
              >
                <span className="relative block aspect-square bg-muted">
                  {card.imageUrl ? (
                    <Image
                      src={card.imageUrl}
                      alt=""
                      fill
                      sizes="(max-width: 640px) 50vw, 25vw"
                      className="object-cover"
                    />
                  ) : null}
                  {typeof card.similarity === "number" ? (
                    <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground">
                      {Math.round(card.similarity * 100)}%
                    </span>
                  ) : null}
                </span>
                <span className="block p-3">
                  <span className="line-clamp-2 text-sm font-semibold leading-snug text-foreground group-hover:text-primary">
                    {card.name}
                  </span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    {card.brand} · SKU {card.sku}
                  </span>
                  {card.highlights.length > 0 ? (
                    <span className="mt-1 line-clamp-2 block text-[11px] text-muted-foreground">
                      {card.highlights.join(" · ")}
                    </span>
                  ) : null}
                  <span className="mt-1.5 block text-sm font-bold text-primary">
                    {formatUsd(card.price)}
                  </span>
                </span>
              </Link>
            ))}
          </div>
          {!expanded && results.length > PAGE_PREVIEW ? (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="mx-auto mt-5 flex items-center gap-1 rounded-full border border-border bg-background px-5 py-2 text-sm font-semibold text-primary transition hover:border-primary/40"
            >
              {t("storefront.imageSearch.viewMore")} (
              {results.length - PAGE_PREVIEW})
              <ChevronDown className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
