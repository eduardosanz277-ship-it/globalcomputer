import { cache } from "react";
import { assertRemoteOk, failOnNetworkError } from "@/lib/errors/rsc-network-error";
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import { slugify } from "@/lib/slugify";

export type StorefrontCategoryWithSubcategories = {
  id: string;
  name: string;
  nameEn: string | null;
  slug: string;
  subcategories: { id: string; name: string; nameEn: string | null; slug: string }[];
};

/**
 * Categorías activas con sus subcategorías (vitrina). Una consulta por petición.
 */
const normalizeSlug = (name: string, slug: string | null | undefined) =>
  slug && slug.trim() ? slug : slugify(name);

export const getStorefrontCategoriesWithSubcategories = cache(
  async (): Promise<StorefrontCategoryWithSubcategories[]> => {
    const supabase = await getCatalogSupabase();

    const [categoriesResult, subcategoriesResult] = await Promise.all([
      supabase
        .from("categories")
        .select("id, name, name_en, slug")
        .is("deleted_at", null)
        .order("name", { ascending: true }),
      supabase
        .from("subcategories")
        .select("id, name, name_en, slug, category_id")
        .is("deleted_at", null)
        .order("name", { ascending: true }),
    ]);

    assertRemoteOk(categoriesResult.error);
    assertRemoteOk(subcategoriesResult.error);

    // SEO9-4 (2026-12-12, aprobado por Jose): el hub /categories enlazaba
    // contenedores sin productos (4 subcategorías con 0 productos y las
    // categorías también vacías), el mismo vacío que el menú y el sitemap
    // ya filtraban. Se aplica aquí la misma regla de Jose que usa
    // navigation.service: ningún contenedor se muestra si no tiene al
    // menos 1 producto activo. La categoría de un producto es su
    // `category_id` directo o la categoría padre de su `subcategory_id`.
    // Conteo paginado (PostgREST corta en 1000 filas); si la lectura
    // falla o queda parcial, NO se filtra nada (comportamiento anterior),
    // para no ocultar contenedores con productos por un error transitorio.
    const activeCountByCategoryId = new Map<string, number>();
    const activeCountBySubcategoryId = new Map<string, number>();
    let productCountsComplete = false;
    {
      const categoryIdBySubcategoryId = new Map(
        (subcategoriesResult.data ?? []).map(
          (row) => [row.id as string, row.category_id as string] as const,
        ),
      );
      const bump = (map: Map<string, number>, id: string | null | undefined) => {
        if (id) map.set(id, (map.get(id) ?? 0) + 1);
      };
      const PAGE = 1000;
      let complete = true;
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await supabase
          .from("products")
          .select("category_id, subcategory_id")
          .eq("active", true)
          .order("id", { ascending: true })
          .range(offset, offset + PAGE - 1);
        if (error) {
          complete = false;
          break;
        }
        const rows = (data ?? []) as {
          category_id: string | null;
          subcategory_id: string | null;
        }[];
        for (const row of rows) {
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

    const byCategory = new Map<
      string,
      { id: string; name: string; nameEn: string | null; slug: string }[]
    >();
    for (const row of subcategoriesResult.data ?? []) {
      if (
        productCountsComplete &&
        (activeCountBySubcategoryId.get(row.id as string) ?? 0) === 0
      ) {
        continue;
      }
      const categoryId = row.category_id as string;
      const list = byCategory.get(categoryId) ?? [];
      list.push({
        id: row.id as string,
        name: row.name as string,
        nameEn:
          row.name_en != null && String(row.name_en).trim() !== ""
            ? String(row.name_en)
            : null,
        slug: normalizeSlug(row.name as string, row.slug as string | null),
      });
      byCategory.set(categoryId, list);
    }

    return (categoriesResult.data ?? [])
      .filter(
        (c) =>
          !productCountsComplete ||
          (activeCountByCategoryId.get(c.id as string) ?? 0) > 0,
      )
      .map((c) => ({
        id: c.id as string,
        name: c.name as string,
        nameEn:
          c.name_en != null && String(c.name_en).trim() !== ""
            ? String(c.name_en)
            : null,
        slug: normalizeSlug(c.name as string, c.slug as string | null),
        subcategories: byCategory.get(c.id as string) ?? [],
      }));
  },
);

/** Categoría activa por id (vitrina). */
export const getStorefrontCategoryById = cache(
  async (
    id: string,
  ): Promise<{ id: string; name: string; nameEn: string | null; slug: string } | null> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("categories")
      .select("id, name, name_en, slug")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      failOnNetworkError(error);
      return null;
    }
    if (!data) return null;
    return {
      id: data.id as string,
      name: data.name as string,
      nameEn:
        data.name_en != null && String(data.name_en).trim() !== ""
          ? String(data.name_en)
          : null,
      slug: normalizeSlug(data.name as string, data.slug as string | null),
    };
  },
);

/** Subcategoría activa por id (incluye `category_id` padre). */
export const getStorefrontSubcategoryById = cache(
  async (
    id: string,
  ): Promise<{
    id: string;
    name: string;
    nameEn: string | null;
    slug: string;
    categoryId: string;
  } | null> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("subcategories")
      .select("id, name, name_en, slug, category_id")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      failOnNetworkError(error);
      return null;
    }
    if (!data) return null;
    return {
      id: data.id as string,
      name: data.name as string,
      nameEn:
        data.name_en != null && String(data.name_en).trim() !== ""
          ? String(data.name_en)
          : null,
      slug: normalizeSlug(data.name as string, data.slug as string | null),
      categoryId: data.category_id as string,
    };
  },
);

/**
 * Subcategoría activa que pertenece a la categoría indicada (vitrina).
 * Útil para URLs `/catalogo/[categoryId]/[subcategoryId]`.
 */
export const getStorefrontSubcategoryInCategory = cache(
  async (
    categoryId: string,
    subcategoryId: string,
  ): Promise<{ id: string; name: string; nameEn: string | null; slug: string } | null> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("subcategories")
      .select("id, name, name_en, slug, category_id")
      .eq("id", subcategoryId)
      .eq("category_id", categoryId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      failOnNetworkError(error);
      return null;
    }
    if (!data) return null;
    return {
      id: data.id as string,
      name: data.name as string,
      nameEn:
        data.name_en != null && String(data.name_en).trim() !== ""
          ? String(data.name_en)
          : null,
      slug: normalizeSlug(data.name as string, data.slug as string | null),
    };
  },
);

export const getStorefrontCategoryBySlug = cache(
  async (
    slug: string,
  ): Promise<{ id: string; name: string; nameEn: string | null; slug: string } | null> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("categories")
      .select("id, name, name_en, slug")
      .eq("slug", slug)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) {
      failOnNetworkError(error);
      return null;
    }
    if (!data) return null;
    return {
      id: data.id as string,
      name: data.name as string,
      nameEn:
        data.name_en != null && String(data.name_en).trim() !== ""
          ? String(data.name_en)
          : null,
      slug: normalizeSlug(data.name as string, data.slug as string | null),
    };
  },
);

export const getStorefrontSubcategoryInCategoryBySlug = cache(
  async (
    categoryId: string,
    slug: string,
  ): Promise<{ id: string; name: string; nameEn: string | null; slug: string } | null> => {
    const supabase = await getCatalogSupabase();
    const { data, error } = await supabase
      .from("subcategories")
      .select("id, name, name_en, slug, category_id")
      .eq("category_id", categoryId)
      .eq("slug", slug)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) {
      failOnNetworkError(error);
      return null;
    }
    if (!data) return null;
    return {
      id: data.id as string,
      name: data.name as string,
      nameEn:
        data.name_en != null && String(data.name_en).trim() !== ""
          ? String(data.name_en)
          : null,
      slug: normalizeSlug(data.name as string, data.slug as string | null),
    };
  },
);
