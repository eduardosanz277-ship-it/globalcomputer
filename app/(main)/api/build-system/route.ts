import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/components/i18n/translations";
import type { Locale } from "@/components/i18n/translations";
import { formatServerErrorMessage } from "@/lib/errors/format-server-error";
import {
  browseBuildSystemProducts,
  browseSelfBuildStepProducts,
  refreshBuildSystemProducts,
  searchBuildSystemProducts,
  type BuildSystemBrowseTab,
  type BuildSystemScope,
} from "@/modules/catalog/build-system.service";
import {
  SELF_BUILD_STEP_SEARCH,
  type SelfBuildPickStepId,
} from "@/components/services/self-build";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Datos de la vía «Ya sé lo que necesito» (Jose, 2026-12-16):
 * búsqueda por referencia, navegación por categoría de cámaras y
 * refresco de precios/stock de la lista armada. Solo precios
 * PÚBLICOS: este endpoint nunca devuelve el precio de compañía.
 */
function parseLocale(value: string | null): Locale {
  if (value && SUPPORTED_LOCALES.includes(value as Locale)) {
    return value as Locale;
  }
  return DEFAULT_LOCALE;
}

function parseScope(value: string | null): BuildSystemScope {
  return value === "camaras" || value === "alarmas" || value === "acceso"
    ? value
    : "all";
}

function parseStep(value: string | null): SelfBuildPickStepId | null {
  if (value && value in SELF_BUILD_STEP_SEARCH) {
    return value as SelfBuildPickStepId;
  }
  return null;
}

function parseTab(value: string | null): BuildSystemBrowseTab {
  return value === "camaras" ||
    value === "kits" ||
    value === "discos" ||
    value === "accesorios"
    ? value
    : "grabadores";
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const locale = parseLocale(searchParams.get("locale"));
  const mode = searchParams.get("mode") ?? "search";

  try {
    if (mode === "browse") {
      const tab = parseTab(searchParams.get("tab"));
      const page = Math.max(
        0,
        Math.min(200, Number.parseInt(searchParams.get("page") ?? "0", 10) || 0),
      );
      const result = await browseBuildSystemProducts(tab, page, locale);
      return NextResponse.json({ mode, tab, page, ...result });
    }
    if (mode === "stepbrowse") {
      // Productos visibles de una sección del formulario (rediseño
      // 2026-12-18): la sección muestra sus productos para escoger
      // y su buscador por referencia al lado, en la misma pantalla.
      const step = parseStep(searchParams.get("step"));
      if (!step) {
        return NextResponse.json(
          { mode, step: null, products: [], total: 0 },
          { status: 400 },
        );
      }
      const page = Math.max(
        0,
        Math.min(200, Number.parseInt(searchParams.get("page") ?? "0", 10) || 0),
      );
      const result = await browseSelfBuildStepProducts(step, page, locale);
      return NextResponse.json({ mode, step, page, ...result });
    }
    if (mode === "refresh") {
      const ids = (searchParams.get("ids") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 40);
      const products = await refreshBuildSystemProducts(ids, locale);
      return NextResponse.json({ mode, products });
    }
    const q = searchParams.get("q") ?? "";
    const scope = parseScope(searchParams.get("family"));
    const result = await searchBuildSystemProducts(q, locale, scope);
    return NextResponse.json({ mode: "search", query: q, ...result });
  } catch (error) {
    console.error("[build-system] failed", error);
    return NextResponse.json(
      {
        error: formatServerErrorMessage(error, locale),
        exact: null,
        matches: [],
        similars: [],
        products: [],
        total: 0,
      },
      { status: 500 },
    );
  }
}
