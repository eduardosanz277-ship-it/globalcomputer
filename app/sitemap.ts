import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";
import { getCatalogSupabase } from "@/lib/supabaseCatalogClient";
import { hasStorefrontOffers } from "@/modules/catalog/storefront-catalog.service";

/**
 * Sitemap público del sitio: portada, páginas fijas, hojas de categoría
 * vivas (marcas, tipos de marca y catálogo), servicios y TODOS los
 * productos activos.
 *
 * ISR con revalidación horaria. Nota (auditoría SEO 2026-12-09): la
 * versión servida quedó congelada el 2026-12-06 y dejó fuera ~390
 * productos creados después; se probó force-dynamic y en Vercel la
 * ruta devolvía 404, así que se mantiene ISR y cada despliegue lo
 * regenera completo.
 */
export const revalidate = 3600;

const PAGE_SIZE = 1000;

type ProductRow = { slug: string | null; updated_at: string | null };

function url(path: string): string {
  return `${SITE_URL}${path}`;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Sin productos en oferta, /products/offers no entra al sitemap
  // (mismo criterio que las hojas vacías de más abajo; auditoría
  // 2026-12-13). Si la comprobación falla, se incluye como antes.
  const offersLive = await hasStorefrontOffers().catch(() => true);
  const entries: MetadataRoute.Sitemap = [
    { url: url("/"), changeFrequency: "daily", priority: 1 },
    { url: url("/products"), changeFrequency: "daily", priority: 0.9 },
    { url: url("/products/featured"), changeFrequency: "daily", priority: 0.7 },
    ...(offersLive
      ? [{ url: url("/products/offers"), changeFrequency: "daily" as const, priority: 0.7 }]
      : []),
    { url: url("/brands"), changeFrequency: "weekly", priority: 0.7 },
    { url: url("/categories"), changeFrequency: "weekly", priority: 0.7 },
    { url: url("/services"), changeFrequency: "weekly", priority: 0.6 },
    {
      url: url("/services/arma-tu-sistema"),
      changeFrequency: "weekly",
      priority: 0.6,
    },
    { url: url("/contact"), changeFrequency: "monthly", priority: 0.5 },
    { url: url("/privacy"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/terms"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/shipping-returns"), changeFrequency: "yearly", priority: 0.3 },
    // Legales enlazadas en el footer que faltaban en el sitemap (vuelta SEO 3).
    { url: url("/warranty"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/accessibility"), changeFrequency: "yearly", priority: 0.3 },
  ];

  try {
    const supabase = await getCatalogSupabase();

    // SEO vuelta 1 (2026-12-11): marcas y tipos SIN productos activos no
    // entran al sitemap. La auditoría encontró 42 tipos activos con 0
    // productos (41 de ellos ya estaban en el sitemap) sirviendo listados
    // vacíos indexables con HTTP 200. Si la lectura de productos falla,
    // los conjuntos quedan vacíos y NO se filtra nada (comportamiento
    // anterior), para que un fallo de lectura nunca recorte el sitemap.
    const liveBrandIds = new Set<string>();
    const liveTypeIds = new Set<string>();
    // SEO vuelta 2 (2026-12-11): el mismo criterio se extiende a las
    // categorías y subcategorías de /catalog. La vuelta 1 filtró marcas
    // y tipos, pero el sitemap seguía incluyendo 2 categorías sin
    // productos (servicios, sin-marca) y las 4 subcategorías (ningún
    // producto activo tiene subcategory_id), todas sirviendo listados
    // vacíos «0 products» con HTTP 200. El menú ya las excluía con este
    // mismo conteo (navigation.service), así que el sitemap queda
    // consistente con la navegación.
    const liveCategoryIds = new Set<string>();
    const liveSubcategoryIds = new Set<string>();
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data: liveRows, error: liveError } = await supabase
        .from("products")
        .select("brand_id, brand_type_id, category_id, subcategory_id")
        .eq("active", true)
        .order("id", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (liveError || !liveRows) {
        console.warn("[sitemap] live brand/type read", liveError?.message);
        liveBrandIds.clear();
        liveTypeIds.clear();
        liveCategoryIds.clear();
        liveSubcategoryIds.clear();
        break;
      }
      for (const row of liveRows as {
        brand_id: string | null;
        brand_type_id: string | null;
        category_id: string | null;
        subcategory_id: string | null;
      }[]) {
        if (row.brand_id) liveBrandIds.add(row.brand_id);
        if (row.brand_type_id) liveTypeIds.add(row.brand_type_id);
        if (row.category_id) liveCategoryIds.add(row.category_id);
        if (row.subcategory_id) liveSubcategoryIds.add(row.subcategory_id);
      }
      if (liveRows.length < PAGE_SIZE) break;
    }
    const filterLive = liveBrandIds.size > 0;

    // Marcas activas y sus tipos activos (hojas /brands/<marca>/<tipo>).
    const { data: brands, error: brandsError } = await supabase
      .from("brands")
      .select("id, slug")
      .eq("active", true);
    if (brandsError) {
      console.warn("[sitemap] brands", brandsError.message);
    }
    const brandSlugById = new Map<string, string>();
    for (const brand of (brands ?? []) as { id: string; slug: string | null }[]) {
      if (brand.slug) {
        brandSlugById.set(brand.id, brand.slug);
        if (!filterLive || liveBrandIds.has(brand.id)) {
          entries.push({
            url: url(`/brands/${brand.slug}`),
            changeFrequency: "weekly",
            priority: 0.7,
          });
        }
      }
    }

    const { data: brandTypes, error: typesError } = await supabase
      .from("brand_types")
      .select("id, slug, brand_id")
      .eq("active", true);
    if (typesError) {
      console.warn("[sitemap] brand_types", typesError.message);
    }
    for (const type of (brandTypes ?? []) as {
      id: string;
      slug: string | null;
      brand_id: string;
    }[]) {
      const brandSlug = brandSlugById.get(type.brand_id);
      if (brandSlug && type.slug && (!filterLive || liveTypeIds.has(type.id))) {
        entries.push({
          url: url(`/brands/${brandSlug}/${type.slug}`),
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }

    // Categorías y subcategorías vivas del catálogo (/catalog/<cat>[/<sub>]).
    const { data: categories, error: categoriesError } = await supabase
      .from("categories")
      .select("id, slug")
      .is("deleted_at", null);
    if (categoriesError) {
      console.warn("[sitemap] categories", categoriesError.message);
    }
    const categorySlugById = new Map<string, string>();
    for (const category of (categories ?? []) as {
      id: string;
      slug: string | null;
    }[]) {
      if (category.slug) {
        categorySlugById.set(category.id, category.slug);
        if (!filterLive || liveCategoryIds.has(category.id)) {
          entries.push({
            url: url(`/catalog/${category.slug}`),
            changeFrequency: "weekly",
            priority: 0.7,
          });
        }
      }
    }

    const { data: subcategories, error: subcategoriesError } = await supabase
      .from("subcategories")
      .select("id, slug, category_id")
      .is("deleted_at", null);
    if (subcategoriesError) {
      console.warn("[sitemap] subcategories", subcategoriesError.message);
    }
    for (const subcategory of (subcategories ?? []) as {
      id: string;
      slug: string | null;
      category_id: string;
    }[]) {
      const categorySlug = categorySlugById.get(subcategory.category_id);
      if (
        categorySlug &&
        subcategory.slug &&
        (!filterLive || liveSubcategoryIds.has(subcategory.id))
      ) {
        entries.push({
          url: url(`/catalog/${categorySlug}/${subcategory.slug}`),
          changeFrequency: "weekly",
          priority: 0.7,
        });
      }
    }

    // Páginas de servicio (/services/<slug>): no estaban en el sitemap.
    const { data: services, error: servicesError } = await supabase
      .from("services")
      .select("slug")
      .order("name", { ascending: true });
    if (servicesError) {
      console.warn("[sitemap] services", servicesError.message);
    }
    for (const service of (services ?? []) as { slug: string | null }[]) {
      if (service.slug) {
        entries.push({
          url: url(`/services/${service.slug}`),
          changeFrequency: "monthly",
          priority: 0.6,
        });
      }
    }

    // Todos los productos activos, paginados (PostgREST corta en 1000).
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data: products, error: productsError } = await supabase
        .from("products")
        .select("slug, updated_at")
        .eq("active", true)
        .order("id", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (productsError) {
        console.warn("[sitemap] products", productsError.message);
        break;
      }
      const rows = (products ?? []) as ProductRow[];
      for (const product of rows) {
        if (!product.slug) continue;
        entries.push({
          url: url(`/products/${product.slug}`),
          lastModified: product.updated_at
            ? new Date(product.updated_at)
            : undefined,
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
      if (rows.length < PAGE_SIZE) break;
    }
  } catch (error) {
    // El sitemap nunca debe tumbar la ruta: se sirve lo estático si la
    // lectura del catálogo falla, y la siguiente regeneración lo completa.
    console.warn("[sitemap] catalog read failed", error);
  }

  return entries;
}
