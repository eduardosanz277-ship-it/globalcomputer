"use server";

import {
  createProductService,
  deleteProductService,
  updateProductService,
} from "@/modules/admin/products/products.service";
import type {
  ExistingProductImageOutput,
  ProductAccessoryInput,
  ProductCharacteristicValueInput,
  ProductInsert,
  ProductUpdate,
} from "@/modules/admin/products/products.types";
import {
  runCatalogServerAction,
  type ServerActionResult,
} from "@/lib/errors/run-server-action";
import { resolveAdminLocale } from "@/modules/admin/admin-errors";
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import { revalidatePath } from "next/cache";

/**
 * Caché de borde (Etapa 4, 2026-12-12): tras guardar/borrar un producto
 * en el admin, las páginas públicas cacheadas afectadas se revalidan al
 * momento en vez de esperar al ciclo ISR (~60 s). La caché de DATOS ya
 * la invalida `runCatalogServerAction` con `updateTag(CATALOG_CACHE_TAG)`;
 * aquí se invalidan las PÁGINAS `(pub)` del producto (ambos idiomas):
 * su ficha y los listados principales, de marca/tipo y de catálogo
 * donde aparece. Nunca rompe el guardado: cualquier fallo aquí se
 * traga y la propagación vuelve al ciclo normal.
 */
async function revalidatePublicProductPaths(
  productId: string | null,
): Promise<void> {
  try {
    const paths = new Set<string>();
    const add = (path: string) => {
      const suffix = path === "/" ? "" : path;
      paths.add(`/en${suffix}`);
      paths.add(`/es${suffix}`);
    };
    add("/");
    add("/products");
    add("/products/featured");
    add("/products/offers");
    add("/categories");

    if (productId) {
      const supabase = await getCatalogSupabase();
      const { data: product } = await supabase
        .from("products")
        .select(
          "slug, brand_id, brand_type_id, category_id, subcategory_id",
        )
        .eq("id", productId)
        .maybeSingle();
      if (product?.slug) add(`/products/${product.slug}`);
      if (product?.brand_id) {
        const { data: brand } = await supabase
          .from("brands")
          .select("slug")
          .eq("id", product.brand_id)
          .maybeSingle();
        if (brand?.slug) {
          add(`/brands/${brand.slug}`);
          if (product.brand_type_id) {
            const { data: brandType } = await supabase
              .from("brand_types")
              .select("slug")
              .eq("id", product.brand_type_id)
              .maybeSingle();
            if (brandType?.slug) {
              add(`/brands/${brand.slug}/${brandType.slug}`);
            }
          }
        }
      }
      if (product?.category_id) {
        const { data: category } = await supabase
          .from("categories")
          .select("slug")
          .eq("id", product.category_id)
          .maybeSingle();
        if (category?.slug) {
          add(`/catalog/${category.slug}`);
          if (product.subcategory_id) {
            const { data: subcategory } = await supabase
              .from("subcategories")
              .select("slug")
              .eq("id", product.subcategory_id)
              .maybeSingle();
            if (subcategory?.slug) {
              add(`/catalog/${category.slug}/${subcategory.slug}`);
            }
          }
        }
      }
    }

    for (const path of paths) revalidatePath(path);
  } catch {
    // La propagación por ciclo ISR sigue activa; nunca fallar el guardado.
  }
}

export async function createProductAction(
  values: ProductInsert,
  locale?: string,
): Promise<ServerActionResult> {
  const resolvedLocale = await resolveAdminLocale(locale);
  const result = await runCatalogServerAction(
    resolvedLocale,
    "admin.errors.products.createFailed",
    () => createProductService(values, undefined, 0, undefined, null, undefined, resolvedLocale),
  );
  if (result.ok) await revalidatePublicProductPaths(null);
  return result;
}

export async function updateProductAction(
  id: string,
  values: ProductUpdate,
  locale?: string,
): Promise<ServerActionResult> {
  const resolvedLocale = await resolveAdminLocale(locale);
  const result = await runCatalogServerAction(
    resolvedLocale,
    "admin.errors.products.updateFailed",
    () => updateProductService(id, values, undefined, 0, undefined, undefined, undefined, null, undefined, resolvedLocale),
  );
  if (result.ok) await revalidatePublicProductPaths(id);
  return result;
}

export async function deleteProductAction(
  id: string,
  locale?: string,
): Promise<ServerActionResult> {
  const resolvedLocale = await resolveAdminLocale(locale);
  const result = await runCatalogServerAction(
    resolvedLocale,
    "admin.errors.products.deleteFailed",
    () => deleteProductService(id, resolvedLocale),
  );
  // El producto ya no existe al revalidar: solo listados (su ficha
  // caduca con el ciclo ISR y devuelve 404 al regenerarse).
  if (result.ok) await revalidatePublicProductPaths(null);
  return result;
}

export async function createProductWithImageAction(
  values: ProductInsert,
  imageFiles?: File[],
  primaryImageIndex?: number,
  characteristicValues?: ProductCharacteristicValueInput[],
  manualPdfFile?: File | null,
  accessories?: ProductAccessoryInput[],
  locale?: string,
): Promise<ServerActionResult> {
  const resolvedLocale = await resolveAdminLocale(locale);
  const result = await runCatalogServerAction(
    resolvedLocale,
    "admin.errors.products.createFailed",
    () =>
      createProductService(
        values,
        imageFiles,
        primaryImageIndex ?? 0,
        characteristicValues,
        manualPdfFile,
        accessories,
        resolvedLocale,
      ),
  );
  if (result.ok) await revalidatePublicProductPaths(null);
  return result;
}

export async function updateProductWithImageAction(
  id: string,
  values: ProductUpdate,
  imageFiles?: File[],
  primaryImageIndex?: number,
  updatedExistingImages?: ExistingProductImageOutput[],
  removedImageIds?: string[],
  characteristicValues?: ProductCharacteristicValueInput[],
  manualPdfFile?: File | null,
  accessories?: ProductAccessoryInput[],
  locale?: string,
): Promise<ServerActionResult> {
  const resolvedLocale = await resolveAdminLocale(locale);
  const result = await runCatalogServerAction(
    resolvedLocale,
    "admin.errors.products.updateFailed",
    () =>
      updateProductService(
        id,
        values,
        imageFiles,
        primaryImageIndex ?? 0,
        updatedExistingImages,
        removedImageIds,
        characteristicValues,
        manualPdfFile,
        accessories,
        resolvedLocale,
      ),
  );
  if (result.ok) await revalidatePublicProductPaths(id);
  return result;
}
