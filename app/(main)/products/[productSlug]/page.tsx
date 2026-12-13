import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import { StorefrontLocalizedName } from "@/components/store/StorefrontLocalizedName";
import { StorefrontProductBackLink } from "@/components/store/StorefrontProductBackLink";
import { StorefrontProductDetailView } from "@/components/store/StorefrontProductDetailView";
import { PRODUCT_COLOR_VARIANTS } from "@/lib/product-color-variants";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { plainTextFromHtml, resolveLocalizedRichHtml } from "@/lib/plainTextFromHtml";
import { normalizeStorefrontFromHref } from "@/lib/storefront-product-nav";
import { resolveStorefrontPriceTier } from "@/lib/storefront-pricing";
import {
  toPublicProductDetail,
  toPublicPurchaseSuggestions,
  toPublicStorefrontProductList,
} from "@/lib/storefront-public";
import { getCurrentUserService } from "@/modules/auth/auth.service";
import { resolveProductDetailBreadcrumbPrefix, resolveProductTaxonomyListingPath } from "@/modules/catalog/storefront-product-breadcrumb.service";
import {
  getStorefrontProductDetailById,
  getStorefrontProductDetailBySlug,
  type StorefrontProductDetail,
} from "@/modules/catalog/storefront-product-detail.service";
import {
  storefrontLocalizedText,
  storefrontProductDisplayName,
} from "@/modules/catalog/storefront-product.shared";
import { listAccessoryStorefrontProducts } from "@/modules/catalog/storefront-product-accessories.service";
import { getPurchaseSuggestions } from "@/modules/catalog/storefront-suggestions.service";
import { listSimilarStorefrontProducts } from "@/modules/catalog/storefront-similar-products.service";
import { listProductReviewsByProductId } from "@/modules/site/leave-review-data.service";
import {
  getJudgemeProductReviews,
  getShopifyProductIdForSku,
} from "@/lib/judgeme/judgeme.server";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";
import { notFound, redirect } from "next/navigation";
import { breadcrumbJsonLd, cleanMetaDescription, productPageTitle, socialMetadata } from "@/lib/seo";
import { SITE_URL } from "@/lib/site-url";
import { JsonLd } from "@/components/seo/JsonLd";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


type Props = {
  params: Promise<{ productSlug: string }> | { productSlug: string };
  searchParams?:
    | Promise<{ from?: string | string[] }>
    | { from?: string | string[] };
};

function firstSearchParam(
  value: string | string[] | undefined,
): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return null;
}

async function resolveProductBySlugParam(
  productSlug: string,
): Promise<{ product: StorefrontProductDetail | null; fromId: boolean }> {
  let product = await getStorefrontProductDetailBySlug(productSlug);
  let fromId = false;
  if (!product && UUID_RE.test(productSlug)) {
    product = await getStorefrontProductDetailById(productSlug);
    fromId = Boolean(product);
  }
  return { product, fromId };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await getServerLocale();
  const { productSlug } = await Promise.resolve(params);
  const { product } = await resolveProductBySlugParam(productSlug);
  if (!product) {
    return {
      title: locale === "en" ? "Product not found" : "Producto no encontrado",
    };
  }
  const displayName = storefrontProductDisplayName(product, locale);
  const brandName = storefrontLocalizedText(
    locale,
    product.brand_name,
    product.brand_name_en,
  );
  const descriptionText = plainTextFromHtml(
    resolveLocalizedRichHtml(
      locale,
      product.description,
      product.description_en,
    ),
  );
  const description =
    cleanMetaDescription(descriptionText) ||
    (locale === "en"
      ? `${displayName} · ${brandName}. Buy at Global Computers USA.`
      : `${displayName} · ${brandName}. Compra en Global Computers USA.`);
  const primaryImage =
    product.images.find((img) => img.is_primary)?.url ??
    product.images[0]?.url ??
    null;
  // Título capado a 70 caracteres (productPageTitle): con `absolute` se
  // sirve exactamente esa cadena, sin que la plantilla del layout vuelva a
  // añadir el sufijo; para nombres cortos el resultado es idéntico al de la
  // plantilla (nombre + « | Global Computers USA»).
  const pageTitle = productPageTitle(displayName);
  return {
    title: { absolute: pageTitle },
    description,
    alternates: { canonical: `/products/${product.slug}` },
    // Open Graph / Twitter de la ficha con la foto real del producto
    // (auditoría SEO 2026-12-09: ninguna ficha emitía estas etiquetas).
    ...socialMetadata({
      title: pageTitle,
      description,
      path: `/products/${product.slug}`,
      image: primaryImage,
    }),
  };
}

export default async function ProductoDetallePage({
  params,
  searchParams,
}: Props) {
  const { productSlug } = await Promise.resolve(params);
  const resolvedSearch = searchParams
    ? await Promise.resolve(searchParams)
    : {};
  const fromParam = normalizeStorefrontFromHref(
    firstSearchParam(resolvedSearch.from),
  );

  const { product, fromId } = await resolveProductBySlugParam(productSlug);
  if (!product) notFound();
  if (fromId || product.slug !== productSlug) {
    const qs = fromParam
      ? `?from=${encodeURIComponent(fromParam)}`
      : "";
    redirect(`/products/${product.slug}${qs}`);
  }

  const [
    user,
    productReviews,
    similarProducts,
    accessoryProducts,
    breadcrumbPrefix,
    taxonomyBackPath,
    judgemeReviews,
  ] = await Promise.all([
    getCurrentUserService(),
    listProductReviewsByProductId(product.id),
    listSimilarStorefrontProducts({
      productId: product.id,
      categoriaId: product.category_id,
      subcategoryId: product.subcategory_id,
      marcaId: product.brand_id,
      tipoProductoId: product.brand_type_id,
      precio: product.price_client,
    }),
    listAccessoryStorefrontProducts(product.id),
    resolveProductDetailBreadcrumbPrefix(product),
    resolveProductTaxonomyListingPath(product),
    getJudgemeProductReviews(product.sku),
  ]);

  // Motor de compra completa: cruza las fichas oficiales del producto y
  // de los candidatos del catálogo (lib/spec-crossing.ts). Si el cruce no
  // cierra con datos verificados, el producto simplemente no sugiere nada.
  const purchaseSuggestions = await getPurchaseSuggestions(
    product,
    accessoryProducts,
  ).catch(() => []);

  const priceTier = resolveStorefrontPriceTier(user?.role);

  // Datos estructurados de la ficha (auditoría SEO 2026-12-09): Product
  // con Offer real del catálogo y BreadcrumbList con la ruta real de
  // navegación (marca → tipo → producto). La valoración agregada solo
  // se emite si el producto tiene reseñas reales registradas.
  const seoLocale = await getServerLocale();
  const seoName = storefrontProductDisplayName(product, seoLocale);
  const seoBrand = storefrontLocalizedText(
    seoLocale,
    product.brand_name,
    product.brand_name_en,
  );
  const seoDescription = cleanMetaDescription(
    plainTextFromHtml(
      resolveLocalizedRichHtml(
        seoLocale,
        product.description,
        product.description_en,
      ),
    ),
    500,
  );
  const ratedReviews = productReviews.filter((r) => r.rating > 0);
  const productJsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: seoName,
    sku: product.sku,
    mpn: product.sku,
    brand: { "@type": "Brand", name: seoBrand },
    description: seoDescription || seoName,
    image: product.images.map((img) => img.url),
    url: `${SITE_URL}/products/${product.slug}`,
    offers: {
      "@type": "Offer",
      url: `${SITE_URL}/products/${product.slug}`,
      priceCurrency: "USD",
      price: product.price_client.toFixed(2),
      availability:
        product.stock > 0
          ? "https://schema.org/InStock"
          : "https://schema.org/BackOrder",
      itemCondition: "https://schema.org/NewCondition",
    },
    ...(ratedReviews.length > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: (
              ratedReviews.reduce((sum, r) => sum + r.rating, 0) /
              ratedReviews.length
            ).toFixed(1),
            reviewCount: ratedReviews.length,
          },
        }
      : {}),
  };
  const breadcrumbItems: { name: string; path?: string }[] = [
    { name: seoLocale === "en" ? "Home" : "Inicio", path: "/" },
    { name: seoBrand, path: `/brands/${product.brand_slug}` },
  ];
  if (product.brand_type_slug) {
    breadcrumbItems.push({
      name: storefrontLocalizedText(
        seoLocale,
        product.brand_type_name,
        product.brand_type_name_en,
      ),
      path: `/brands/${product.brand_slug}/${product.brand_type_slug}`,
    });
  }
  breadcrumbItems.push({ name: seoName });

  return (
    <main className="min-h-[60vh] bg-gradient-to-b from-muted/25 to-background">
      <JsonLd data={productJsonLd} />
      <JsonLd data={breadcrumbJsonLd(breadcrumbItems)} />
      {/*
        Barra «Volver» persistente: queda fija bajo el header del sitio
        durante todo el scroll de la ficha (móvil y escritorio), para que
        el regreso al listado esté siempre a mano sin tapar el contenido
        ni la barra de compra fija inferior.
      */}
      <div className="gc-m-unstick sticky top-[var(--site-header-height)] z-40 h-[var(--site-back-band-height)] border-b border-border/60 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
          <StorefrontProductBackLink
            className={inter.className}
            fromPath={fromParam}
            taxonomyPath={taxonomyBackPath}
          />
        </div>
      </div>

      <div className="border-b border-border/60 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <MarketingBreadcrumb
            className={inter.className}
            items={[
              { label: <LocalizedText es="Inicio" en="Home" />, href: "/" },
              ...breadcrumbPrefix,
              {
                label: (
                  <StorefrontLocalizedName
                    name={product.name}
                    nameEn={product.name_en}
                  />
                ),
              },
            ]}
          />
        </div>
      </div>

      <div className="mx-auto mt-4 max-w-7xl px-4 pb-8 sm:px-6 lg:px-8">
        {/*
          Regla de Jose (auditoría 2026-12-13): sin cuenta de compañía
          aprobada, ningún `price_business` real sale del servidor en la
          ficha dinámica (producto, variantes, similares, accesorios y
          sugerencias de compra). Las cuentas de compañía con sesión
          siguen recibiendo sus precios reales.
        */}
        <StorefrontProductDetailView
          product={
            priceTier === "business" ? product : toPublicProductDetail(product)
          }
          priceTier={priceTier}
          initialProductReviews={productReviews}
          similarProducts={
            priceTier === "business"
              ? similarProducts
              : toPublicStorefrontProductList(similarProducts)
          }
          accessoryProducts={
            priceTier === "business"
              ? accessoryProducts
              : toPublicStorefrontProductList(accessoryProducts)
          }
          purchaseSuggestions={
            priceTier === "business"
              ? purchaseSuggestions
              : toPublicPurchaseSuggestions(purchaseSuggestions)
          }
          colorVariants={PRODUCT_COLOR_VARIANTS[product.slug] ?? null}
          judgemeReviews={judgemeReviews}
          judgemeProductId={getShopifyProductIdForSku(product.sku)}
        />
      </div>
    </main>
  );
}
