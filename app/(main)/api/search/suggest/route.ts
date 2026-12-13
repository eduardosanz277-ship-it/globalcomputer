import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/components/i18n/translations";
import { formatServerErrorMessage } from "@/lib/errors/format-server-error";
import { isNetworkActionError } from "@/lib/errors/network-action-error";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { getCatalogSearchSuggestions } from "@/modules/catalog/catalog-search.service";
import type { Locale } from "@/components/i18n/translations";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function parseLocale(value: string | null): Locale {
  if (value && SUPPORTED_LOCALES.includes(value as Locale)) {
    return value as Locale;
  }
  return DEFAULT_LOCALE;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? "";
  const locale = parseLocale(searchParams.get("locale"));

  try {
    const suggestions = await getCatalogSearchSuggestions(q, locale);
    // Regla de Jose (auditoría 2026-12-13): el precio de compañía no sale
    // del servidor para quien no tiene cuenta de compañía aprobada.
    const user = await getCurrentUserService();
    if (resolveStorefrontPriceTier(user?.role) !== "business") {
      suggestions.products = suggestions.products.map((product) => ({
        ...product,
        priceBusiness: product.price,
      }));
    }
    return NextResponse.json(suggestions);
  } catch (error) {
    console.error("[search/suggest] failed", error);
    const network = isNetworkActionError(error);
    return NextResponse.json(
      {
        query: q,
        products: [],
        brands: [],
        categories: [],
        error: formatServerErrorMessage(error, locale),
        ...(network ? { code: "NETWORK" as const } : {}),
      },
      { status: network ? 503 : 500 },
    );
  }
}
