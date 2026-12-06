import { NextResponse } from "next/server";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
} from "@/components/i18n/translations";
import type { Locale } from "@/components/i18n/translations";
import { translate } from "@/lib/i18n/get-translation";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { isSameOriginFormRequest } from "@/lib/http/same-origin";
import {
  ImageSearchNotConfiguredError,
  ImageSearchProviderError,
  ImageSearchRateLimitError,
  searchProductsByImage,
} from "@/modules/chat/image-search.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(req: Request) {
  if (!isSameOriginFormRequest(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const locale: Locale = await getServerLocale().catch(() => DEFAULT_LOCALE);
  const resolvedLocale = SUPPORTED_LOCALES.includes(locale)
    ? locale
    : DEFAULT_LOCALE;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: translate(resolvedLocale, "storefront.imageSearch.errorType"), code: "BAD_TYPE" as const },
      { status: 400 },
    );
  }

  const file = form.get("photo");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: translate(resolvedLocale, "storefront.imageSearch.errorType"), code: "BAD_TYPE" as const },
      { status: 400 },
    );
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: translate(resolvedLocale, "storefront.imageSearch.errorType"), code: "BAD_TYPE" as const },
      { status: 400 },
    );
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return NextResponse.json(
      { error: translate(resolvedLocale, "storefront.imageSearch.errorTooBig"), code: "TOO_BIG" as const },
      { status: 400 },
    );
  }

  // Recortes centrales opcionales (photo_c80, photo_c65) que el navegador
  // genera de la misma foto para el modo débil de la búsqueda. Se validan
  // igual que la foto principal; uno inválido se ignora, no bloquea.
  const variantFiles: File[] = [];
  for (const field of ["photo_c80", "photo_c65"]) {
    const variant = form.get(field);
    if (
      variant instanceof File &&
      ALLOWED_TYPES.has(variant.type) &&
      variant.size <= MAX_PHOTO_BYTES
    ) {
      variantFiles.push(variant);
    }
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const variants = await Promise.all(
      variantFiles.map(async (variant) => ({
        base64: Buffer.from(await variant.arrayBuffer()).toString("base64"),
        mimeType: variant.type,
      })),
    );
    const result = await searchProductsByImage(
      req,
      {
        base64: buffer.toString("base64"),
        mimeType: file.type,
        variants,
        // DIAG TEMPORAL (2026-12-06): se retira al cerrar la batería.
        diagToken:
          typeof form.get("diag") === "string"
            ? (form.get("diag") as string)
            : undefined,
      },
      resolvedLocale,
    );
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ImageSearchNotConfiguredError) {
      return NextResponse.json(
        {
          error: translate(resolvedLocale, "storefront.imageSearch.notConfigured"),
          code: error.code,
        },
        { status: 503 },
      );
    }
    if (error instanceof ImageSearchRateLimitError) {
      return NextResponse.json(
        { error: translate(resolvedLocale, "storefront.chat.rateLimited"), code: error.code },
        { status: 429 },
      );
    }
    if (error instanceof ImageSearchProviderError) {
      return NextResponse.json(
        { error: translate(resolvedLocale, "storefront.imageSearch.errorGeneric"), code: error.code },
        { status: 502 },
      );
    }
    console.error("[api/image-search] failed", error);
    return NextResponse.json(
      { error: translate(resolvedLocale, "storefront.imageSearch.errorGeneric") },
      { status: 500 },
    );
  }
}
