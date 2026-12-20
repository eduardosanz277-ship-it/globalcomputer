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
  getIncludedRecorderModel,
  getKitDiskSuggestion,
  getKitExpansionSuggestion,
  getRecorderDiskSuggestion,
  isIncludedRecorderSku,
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
 *
 * Cobertura por producto (Jose 2026-12-19 22:21): la recomendación
 * cubre TODOS los productos del carrito, no solo el primero que se
 * procesa. Antes la lista era una sola cola con tope global: la
 * primera base con muchas sugerencias (una cámara análoga con 6 DVR
 * emparejados) agotaba el tope y el kit que iba después se quedaba sin
 * su cámara de expansión. Ahora cada base construye SU lista y la
 * fusión es round-robin: una sugerencia de cada base por vuelta, así
 * toda base con escenario aparece antes de que alguna repita, y el
 * tope global se reparte sin que un producto tape a los demás.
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
    const bases = await fetchCompletionBases(ids);

    // Lista de candidatas POR BASE, en el orden de prioridad de cada
    // producto. Ninguna base comparte presupuesto con otra en esta
    // fase: el reparto justo ocurre en la fusión round-robin.
    const perBase: StorefrontProduct[][] = [];

    for (const id of ids) {
      const list: StorefrontProduct[] = [];
      const localSeen = new Set<string>();
      // Se asigna tras clasificar la base: el grabador que el propio
      // kit ya trae documentado no se sugiere como completación.
      let ownRecorderModel: string | null = null;
      const pushLocal = (product: StorefrontProduct) => {
        if (inCart.has(product.id) || localSeen.has(product.id)) return;
        if (
          ownRecorderModel != null &&
          isIncludedRecorderSku(product.sku, ownRecorderModel)
        ) {
          return;
        }
        localSeen.add(product.id);
        list.push(product);
      };
      const demotedColor: StorefrontProduct[] = [];

      const base = bases.get(id);
      const baseClass = base
        ? classifyProductClass({
            name: base.name,
            typeName: base.brand_type_name,
          })
        : "other";
      // El grabador que el propio kit ya trae documentado no es una
      // completación: no se sugiere (misma regla que en la ficha).
      ownRecorderModel =
        base && baseClass === "kit" ? getIncludedRecorderModel(base) : null;

      // 1. Expansión y completación propias de la base.
      if (base && baseClass === "kit") {
        const expansion = await getKitExpansionSuggestion(base);
        if (expansion) pushLocal(expansion.product);
        if (list.length < MAX_SUGGESTIONS) {
          const disk = await getKitDiskSuggestion(base);
          if (disk) pushLocal(disk.product);
        }
      } else if (base && baseClass === "recorder") {
        const disk = await getRecorderDiskSuggestion(base);
        if (disk) pushLocal(disk.product);
      }

      // 1b. Escenario razonado para ESTE producto (pase producto por
      // producto, 2026-12-19): su lista propia manda sobre los
      // documentados sin ordenar del paso 2.
      if (list.length < MAX_SUGGESTIONS) {
        const scenario = getScenarioSuggestions(id);
        if (scenario.length > 0) {
          const cards = await getStorefrontProductsByIds(
            scenario.map((entry) => entry.id),
          );
          const cardById = new Map(cards.map((card) => [card.id, card]));
          for (const entry of scenario) {
            const card = cardById.get(entry.id);
            if (card) pushLocal(card);
            if (list.length >= MAX_SUGGESTIONS) break;
          }
        }
      }

      // 2. Compatibles documentados, sin sustitutos de la misma clase.
      if (list.length < MAX_SUGGESTIONS) {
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
          if (
            familyIds.some((fid) => fid !== accessory.id && localSeen.has(fid))
          ) {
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
          pushLocal(accProduct);
          if (list.length >= MAX_SUGGESTIONS) break;
        }
      }

      // Documentados que solo existen en otro color: al final de la
      // lista de SU base, tras cualquier opción de su color.
      for (const card of demotedColor) pushLocal(card);

      perBase.push(list);
    }

    // Fusión round-robin: una sugerencia de cada base por vuelta, con
    // puntero por base que salta lo ya emitido, lo que ya va en el
    // carrito y el gemelo de color de algo ya sugerido por otra base.
    // Así las primeras posiciones cubren todas las bases con
    // escenario antes de que cualquier base aporte su segunda.
    const products: StorefrontProduct[] = [];
    const emitted = new Set<string>();
    const pointers = perBase.map(() => 0);
    let anyLeft = true;
    while (products.length < MAX_SUGGESTIONS && anyLeft) {
      anyLeft = false;
      for (
        let b = 0;
        b < perBase.length && products.length < MAX_SUGGESTIONS;
        b++
      ) {
        const list = perBase[b];
        while (pointers[b] < list.length) {
          const candidate = list[pointers[b]++];
          anyLeft = true;
          if (inCart.has(candidate.id) || emitted.has(candidate.id)) {
            continue;
          }
          const familyIds = getVariantFamilyIds(candidate.id);
          if (
            familyIds.some((fid) => fid !== candidate.id && emitted.has(fid))
          ) {
            continue;
          }
          emitted.add(candidate.id);
          products.push(candidate);
          break;
        }
      }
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
