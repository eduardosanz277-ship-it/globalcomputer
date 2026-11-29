import { cookies, headers } from "next/headers";
import type { Locale } from "@/components/i18n/translations";
import { SUPPORTED_LOCALES } from "@/components/i18n/translations";
import { GC_LOCALE_COOKIE_NAME, parseLocaleCookieValue } from "@/lib/i18n/locale-cookie";
import { recognizedAppLocale } from "@/lib/i18n/parse-locale";

export type ServerLocale = Locale;

/**
 * Detección desde `Accept-Language`: recorre las entradas por peso `q`
 * (de mayor a menor, respetando el orden original ante empates) y devuelve el
 * primer idioma soportado que el navegador acepta (`es-*` → `es`, `en-*` → `en`).
 * Si el navegador no acepta ninguno de los dos idiomas del sitio, se sirve inglés.
 */
export function localeFromAcceptLanguage(
  acceptLanguage: string | null | undefined,
): ServerLocale {
  if (!acceptLanguage) return "en";

  const entries = acceptLanguage
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.split(";").map((s) => s.trim());
      let q = 1;
      for (const param of params) {
        if (param.startsWith("q=")) {
          const parsed = Number.parseFloat(param.slice(2));
          if (!Number.isNaN(parsed)) q = parsed;
        }
      }
      return { tag: tag?.toLowerCase() ?? "", q, index };
    })
    .filter((entry) => entry.tag && entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);

  for (const entry of entries) {
    const locale = recognizedAppLocale(entry.tag);
    if (locale && SUPPORTED_LOCALES.includes(locale)) {
      return locale;
    }
  }

  return "en";
}

/**
 * Locale para RSC, `generateMetadata` y textos SSR.
 * Orden: cookie (`gc_locale`, la elección manual del visitante manda) →
 * detección por `Accept-Language` del navegador → inglés.
 */
export async function getServerLocale(): Promise<ServerLocale> {
  const cookieStore = await cookies();
  const fromCookie = parseLocaleCookieValue(cookieStore.get(GC_LOCALE_COOKIE_NAME)?.value);
  if (fromCookie && SUPPORTED_LOCALES.includes(fromCookie)) {
    return fromCookie;
  }

  const headersList = await headers();
  return localeFromAcceptLanguage(headersList.get("accept-language"));
}
