import { NextResponse } from "next/server";
import { isNetworkActionError } from "@/lib/errors/network-action-error";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import { toPublicStorefrontProductList } from "@/lib/storefront-public";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { getScenarioSuggestions } from "@/lib/product-scenarios";
import {
  getProductColor,
  getSameColorSiblingId,
  getVariantFamilyIds,
} from "@/lib/scenario-color-variants";
import { listAccessoryStorefrontProducts } from "@/modules/catalog/storefront-product-accessories.service";
import { getStorefrontProductsByIds } from "@/modules/catalog/storefront-products.service";
import type { StorefrontProduct } from "@/modules/catalog/storefront-products.service";
import {
  classifyProductClass,
  fetchCompletionBases,
  getKitDiskSuggestion,
  getKitExpansionSuggestion,
  getRecorderDiskSuggestion,
  isSameClassSubstitute,
} from "@/modules/catalog/storefront-suggestions.service";

const MAX_SUGGESTIONS = 6;

/**
 * GET /api/carrito/compatibles?ids=uuid1,uuid2
 * Sugerencias bajo el carrito. Regla de Jose (2026-12-19, universal):
 * las sugerencias COMPLETAN o EXPANDEN lo que el cliente lleva, nunca
 * son sustitutos de la misma clase. Por cada producto del carrito, en
 * este orden:
 * 1. Su expansión natural documentada: en un kit, la cámara exacta que
 *    el kit ya trae si su grabador tiene canales libres; y el disco de
 *    vigilancia que le falta a un kit o grabador vendido sin disco.
 * 2. Los compatibles documentados por el fabricante para ese producto
 *    (tabla product_accessories), vetando los de su misma clase.
 * Sin relleno de «misma categoría» (prohibido por Jose): si no hay
 * expansión ni documentados, van pocas sugerencias o ninguna.
 * Sin duplicados y excluyendo lo que ya está en el carrito.
 */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const raw = searchParams.get("ids") ?? "";
  // Mismo blindaje que /api/carrito/productos: ids que no son UUID se
  // descartan en vez de romper la consulta con un 500 (auditoría UX
  // 2026-12-14).
  const ids = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => UUID_RE.test(s));
  if (ids.length === 0) {
    return NextResponse.json({ products: [] });
  }
  if (ids.length > 100) {
    return NextResponse.json({ error: "Demasiados ids" }, { status: 400 });
  }
  try {
    const inCart = new Set(ids);
    const seen = new Set<string>();
    const products: StorefrontProduct[] = [];
    const push = (product: StorefrontProduct) => {
      if (inCart.has(product.id) || seen.has(product.id)) return;
      seen.add(product.id);
      products.push(product);
    };

    const bases = await fetchCompletionBases(ids);
    const demotedColor: StorefrontProduct[] = [];

    for (const id of ids) {
      if (products.length >= MAX_SUGGESTIONS) break;
      const base = bases.get(id);
      const baseClass = base
        ? classifyProductClass({
            name: base.name,
            typeName: base.brand_type_name,
          })
        : "other";

      // 1. Expansión y completación propias de la base.
      if (base && baseClass === "kit") {
        const expansion = await getKitExpansionSuggestion(base);
        if (expansion) push(expansion.product);
        if (products.length < MAX_SUGGESTIONS) {
          const disk = await getKitDiskSuggestion(base);
          if (disk) push(disk.product);
        }
      } else if (base && baseClass === "recorder") {
        const disk = await getRecorderDiskSuggestion(base);
        if (disk) push(disk.product);
      }
      if (products.length >= MAX_SUGGESTIONS) break;

      // 1b. Escenario razonado para ESTE producto (pase producto por
      // producto, 2026-12-19): su lista propia manda sobre los
      // documentados sin ordenar del paso 2.
      const scenario = getScenarioSuggestions(id);
      if (scenario.length > 0) {
        const cards = await getStorefrontProductsByIds(
          scenario.map((entry) => entry.id),
        );
        const cardById = new Map(cards.map((card) => [card.id, card]));
        for (const entry of scenario) {
          const card = cardById.get(entry.id);
          if (card) push(card);
          if (products.length >= MAX_SUGGESTIONS) break;
        }
      }
      if (products.length >= MAX_SUGGESTIONS) break;

      // 2. Compatibles documentados, sin sustitutos de la misma clase.
      const baseColor = getProductColor(id);
      const accessories = await listAccessoryStorefrontProducts(id);
      for (const accessory of accessories) {
        if (
          isSameClassSubstitute(baseClass, {
            name: accessory.name,
            typeSlug: accessory.brand_type_slug,
          })
        ) {
          continue;
        }
        // Variante de color (Jose 2026-12-19 21:39/21:40): el gemelo
        // del color contrario de un producto ya sugerido no entra; si
        // la base tiene color y el documentado existe en su color, se
        // sugiere ese gemelo; si solo existe en otro color, va al final.
        const familyIds = getVariantFamilyIds(accessory.id);
        if (familyIds.some((fid) => fid !== accessory.id && seen.has(fid))) {
          continue;
        }
        let accProduct: StorefrontProduct = accessory;
        let demoteForColor = false;
        if (baseColor) {
          const siblingId = getSameColorSiblingId(accessory.id, baseColor);
          if (siblingId) {
            const [siblingCard] =
              await getStorefrontProductsByIds([siblingId]);
            if (siblingCard) accProduct = siblingCard;
          } else {
            const accColor = getProductColor(accessory.id);
            if (accColor && accColor !== baseColor) demoteForColor = true;
          }
        }
        if (demoteForColor) {
          demotedColor.push(accProduct);
          continue;
        }
        push(accProduct);
        if (products.length >= MAX_SUGGESTIONS) break;
      }
    }

    // Documentados que solo existen en otro color: al final, tras
    // cualquier opción del color de la base, y nunca si su gemelo del
    // color correcto ya entró por otra vía.
    for (const card of demotedColor) {
      if (products.length >= MAX_SUGGESTIONS) break;
      const familyIds = getVariantFamilyIds(card.id);
      if (familyIds.some((fid) => fid !== card.id && seen.has(fid))) continue;
      push(card);
    }

    // Regla de Jose (auditoría 2026-12-13): el precio de compañía solo lo
    // recibe una cuenta de compañía aprobada con sesión; al resto las
    // sugerencias viajan con el campo igualado al precio público.
    const user = await getCurrentUserService();
    const visible =
      resolveStorefrontPriceTier(user?.role) === "business"
        ? products.slice(0, MAX_SUGGESTIONS)
        : toPublicStorefrontProductList(products.slice(0, MAX_SUGGESTIONS));
    return NextResponse.json({ products: visible });
  } catch (error: unknown) {
    const network = isNetworkActionError(error);
    return NextResponse.json(
      {
        error: "No se pudieron cargar los productos compatibles.",
        ...(network ? { code: "NETWORK" } : {}),
      },
      { status: network ? 503 : 500 },
    );
  }
}
