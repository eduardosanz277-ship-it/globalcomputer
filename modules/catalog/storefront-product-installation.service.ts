import {
  resolveProductInstallation,
  type ProductInstallationInfo,
} from "@/lib/product-installation";
import {
  getStorefrontCategoryById,
  getStorefrontSubcategoryById,
} from "@/modules/catalog/storefront-categories.service";
import type { StorefrontProductDetail } from "@/modules/catalog/storefront-product-detail.service";

/**
 * Resuelve si la ficha del producto muestra el bloque «¿Lo quieres
 * instalado?» y con qué servicio del formulario de contacto. El criterio
 * vive en `lib/product-installation.ts`; aquí solo se resuelve el slug
 * de la categoría del producto (directa o vía su subcategoría), igual
 * que hace el servicio de migas de la ficha.
 */
export async function resolveStorefrontProductInstallation(
  product: StorefrontProductDetail,
): Promise<ProductInstallationInfo | null> {
  let categoryId = product.category_id;
  if (!categoryId && product.subcategory_id) {
    const subcategory = await getStorefrontSubcategoryById(
      product.subcategory_id,
    ).catch(() => null);
    categoryId = subcategory?.categoryId ?? null;
  }

  let categorySlug: string | null = null;
  if (categoryId) {
    const category = await getStorefrontCategoryById(categoryId).catch(
      () => null,
    );
    categorySlug = category?.slug ?? null;
  }

  return resolveProductInstallation({
    categorySlug,
    brandTypeSlug: product.brand_type_slug,
  });
}
