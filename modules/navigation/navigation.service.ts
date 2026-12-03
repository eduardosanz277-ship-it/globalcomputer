import { cache } from "react";
import { isNetworkActionError } from "@/lib/errors/network-action-error";
import { throwRemoteError } from "@/lib/errors/rsc-network-error";
import { getCatalogSupabase, withCatalogCache } from "@/lib/supabaseCatalogClient";
import { slugify } from "@/lib/slugify";
import {
  NavigationBrand,
  NavigationBrandType,
  NavigationCatalogCategory,
  NavigationCharacteristicGeneral,
  NavigationData,
  NavigationService,
} from "./navigation.types";
import { buildCategoryFamilies } from "./category-families";

const normalizeSlug = (name: string, slug: string | null | undefined) =>
  slug && slug.trim() ? slug : slugify(name);

/**
 * Una sola ejecución por petición (`cache`): evita duplicar consultas cuando varios
 * componentes del mismo render llaman (p. ej. `page.tsx` + `StoreHero`).
 * Además se comparte entre peticiones (`withCatalogCache`): se pide en casi todas las páginas.
 */
export const getNavigationData = cache(withCatalogCache("navigation-data", async (): Promise<NavigationData> => {
  const supabase = await getCatalogSupabase();

  const [
    generalResult,
    specificResult,
    brandsResult,
    brandTypesResult,
    servicesResult,
    categoriesResult,
    subcategoriesResult,
  ] = await Promise.all([
    supabase
      .from("product_characteristics_general")
      .select("id, name, name_en, slug")
      .eq("active", true)
      .order("name"),
    supabase
      .from("product_characteristics_specific")
      .select("id, name, name_en, slug, general_id")
      .eq("active", true)
      .order("name"),
    supabase
      .from("brands")
      .select("id, name, name_en, slug")
      .eq("active", true)
      .order("name"),
    supabase
      .from("brand_types")
      .select("id, name, name_en, brand_id, slug")
      .eq("active", true)
      .order("name"),
    supabase
      .from("services")
      .select("id, name, name_en, description, slug")
      .order("name"),
    supabase
      .from("categories")
      .select("id, name, name_en, slug")
      .is("deleted_at", null)
      .order("name"),
    supabase
      .from("subcategories")
      .select("id, name, name_en, slug, category_id")
      .is("deleted_at", null)
      .order("name"),
  ]);

  for (const result of [
    generalResult,
    specificResult,
    brandsResult,
    brandTypesResult,
    servicesResult,
    categoriesResult,
    subcategoriesResult,
  ]) {
    if (result.error && isNetworkActionError(result.error)) {
      throwRemoteError(result.error);
    }
  }

  if (generalResult.error) {
    console.warn(
      "Navigation: failed to load product_characteristics_general",
      generalResult.error,
    );
  }
  if (specificResult.error) {
    console.warn(
      "Navigation: failed to load product_characteristics_specific",
      specificResult.error,
    );
  }
  if (brandsResult.error) {
    console.warn("Navigation: failed to load brands", brandsResult.error);
  }
  if (brandTypesResult.error) {
    console.warn(
      "Navigation: failed to load brand types",
      brandTypesResult.error,
    );
  }
  if (servicesResult.error) {
    console.warn("Navigation: failed to load services", servicesResult.error);
  }
  if (categoriesResult.error) {
    console.warn("Navigation: failed to load categories", categoriesResult.error);
  }
  if (subcategoriesResult.error) {
    console.warn(
      "Navigation: failed to load subcategories",
      subcategoriesResult.error,
    );
  }

  const generalMap = new Map<string, NavigationCharacteristicGeneral>();
  const generalRows = generalResult.data ?? [];
  for (const row of generalRows) {
    generalMap.set(row.id, {
      id: row.id,
      name: row.name,
      slug: normalizeSlug(row.name, row.slug ?? null),
      nameEn: row.name_en ?? null,
      specifics: [],
    });
  }

  const specificRows = specificResult.data ?? [];
  for (const row of specificRows) {
    const general = generalMap.get(row.general_id);
    if (general) {
      general.specifics.push({
        id: row.id,
        name: row.name,
        slug: normalizeSlug(row.name, row.slug ?? null),
        nameEn: row.name_en ?? null,
      });
    }
  }

  const brandsMap = new Map<string, NavigationBrand>();
  const brandsRows = brandsResult.data ?? [];
  for (const row of brandsRows) {
    brandsMap.set(row.id, {
      id: row.id,
      name: row.name,
      slug: normalizeSlug(row.name, row.slug ?? null),
      nameEn: row.name_en ?? null,
      brandTypes: [],
    });
  }

  const brandTypeRows = brandTypesResult.data ?? [];
  for (const row of brandTypeRows) {
    const brand = brandsMap.get(row.brand_id);
    if (brand) {
      brand.brandTypes.push({
        id: row.id,
        name: row.name,
        slug: normalizeSlug(row.name, row.slug ?? null),
        nameEn: row.name_en ?? null,
      });
    }
  }

  const servicesRows = servicesResult.data ?? [];
  const services: NavigationService[] = servicesRows.map((row) => ({
    id: row.id,
    name: row.name,
    nameEn: row.name_en ?? null,
    description: row.description,
    slug: normalizeSlug(row.name, row.slug),
  }));

  const categoriesMap = new Map<string, NavigationCatalogCategory>();
  const categoryRows = categoriesResult.data ?? [];
  for (const row of categoryRows) {
    categoriesMap.set(row.id, {
      id: row.id,
      name: row.name,
      slug: normalizeSlug(row.name, row.slug),
      nameEn: row.name_en ?? null,
      subcategories: [],
    });
  }
  const subcategoryRows = subcategoriesResult.data ?? [];
  for (const row of subcategoryRows) {
    const cat = categoriesMap.get(row.category_id);
    if (cat) {
      cat.subcategories.push({
        id: row.id,
        name: row.name,
        slug: normalizeSlug(row.name, row.slug),
        nameEn: row.name_en ?? null,
      });
    }
  }

  // Conteo de productos activos por marca, tipo de marca, categoría y
  // subcategoría. Alimenta las familias del menú «Categorías» y el filtro de
  // contenedores visibles: por regla de Jose, ningún contenedor (marca, tipo
  // o categoría) se muestra si no tiene al menos 1 producto activo.
  // Paginado porque PostgREST corta en 1000 filas.
  const activeCountByBrandTypeId = new Map<string, number>();
  const activeCountByBrandId = new Map<string, number>();
  const activeCountByCategoryId = new Map<string, number>();
  const activeCountBySubcategoryId = new Map<string, number>();
  // Solo se filtran contenedores si el conteo terminó completo; con un conteo
  // parcial se devuelven las listas sin filtrar (comportamiento anterior) para
  // no ocultar contenedores con productos por un error transitorio.
  let productCountsComplete = false;
  {
    const categoryIdBySubcategoryId = new Map(
      subcategoryRows.map((row) => [row.id, row.category_id]),
    );
    const bump = (map: Map<string, number>, id: string | null | undefined) => {
      if (id) map.set(id, (map.get(id) ?? 0) + 1);
    };
    const PAGE = 1000;
    let complete = true;
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await supabase
        .from("products")
        .select("brand_id, brand_type_id, category_id, subcategory_id")
        .eq("active", true)
        .range(offset, offset + PAGE - 1);
      if (error) {
        console.warn("Navigation: failed to count products", error);
        complete = false;
        break;
      }
      const rows = data ?? [];
      for (const row of rows) {
        bump(activeCountByBrandTypeId, row.brand_type_id);
        bump(activeCountByBrandId, row.brand_id);
        // La categoría de un producto es su `category_id` directo o la
        // categoría padre de su `subcategory_id` (mismo criterio del listado).
        bump(activeCountByCategoryId, row.category_id);
        bump(activeCountBySubcategoryId, row.subcategory_id);
        if (row.subcategory_id) {
          bump(
            activeCountByCategoryId,
            categoryIdBySubcategoryId.get(row.subcategory_id),
          );
        }
      }
      if (rows.length < PAGE) break;
    }
    productCountsComplete = complete;
  }

  const allBrands = Array.from(brandsMap.values());
  const brands = productCountsComplete
    ? allBrands
        .filter((brand) => (activeCountByBrandId.get(brand.id) ?? 0) > 0)
        .map((brand) => ({
          ...brand,
          brandTypes: brand.brandTypes.filter(
            (brandType) =>
              (activeCountByBrandTypeId.get(brandType.id) ?? 0) > 0,
          ),
        }))
    : allBrands;

  const allCatalogCategories = Array.from(categoriesMap.values());
  const catalogCategories = productCountsComplete
    ? allCatalogCategories
        .filter(
          (category) => (activeCountByCategoryId.get(category.id) ?? 0) > 0,
        )
        .map((category) => ({
          ...category,
          subcategories: category.subcategories.filter(
            (subcategory) =>
              (activeCountBySubcategoryId.get(subcategory.id) ?? 0) > 0,
          ),
        }))
    : allCatalogCategories;

  return {
    characteristicsGeneral: Array.from(generalMap.values()),
    brands,
    services,
    catalogCategories,
    categoryFamilies: buildCategoryFamilies(brands, activeCountByBrandTypeId),
  };
}));
