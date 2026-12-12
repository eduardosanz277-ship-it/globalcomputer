/**
 * Ficha de producto del árbol PÚBLICO cacheable `(pub)` (proyecto de
 * caché de borde, Etapa 3, 2026-12-12).
 *
 * Gemela de `app/(main)/products/[productSlug]/page.tsx` con las
 * diferencias del diseño (§3): sin sesión (tier siempre «client»), el
 * idioma llega por prop desde el segmento `[locale]`, el parámetro
 * `from` no existe en la variante cacheada (las URLs con `?from=…` no
 * las clasifica el proxy y van al árbol dinámico) y TODOS los DTO que
 * cruzan a componentes cliente van saneados con los sanitizadores de la
 * Etapa 1 (producto, variantes, similares, accesorios y los productos
 * embebidos en las sugerencias de compra): el artefacto cacheado jamás
 * contiene un precio de compañía.
 */
import { MarketingBreadcrumb } from "@/components/marketing/MarketingBreadcrumb";
import { LocalizedText } from "@/components/i18n/LocalizedText";
import type { Locale } from "@/components/i18n/translations";
import { StorefrontLocalizedName } from "@/components/store/StorefrontLocalizedName";
import { StorefrontProductBackLink } from "@/components/store/StorefrontProductBackLink";
import { StorefrontProductDetailView } from "@/components/store/StorefrontProductDetailView";
import { PRODUCT_COLOR_VARIANTS } from "@/lib/product-color-variants";
import {
  plainTextFromHtml,
  resolveLocalizedRichHtml,
} from "@/lib/plainTextFromHtml";
import {
  toPublicProductDetail,
  toPublicStorefrontProduct,
  toPublicStorefrontProductList,
} from "@/lib/storefront-public";
import {
  resolveProductDetailBreadcrumbPrefix,
  resolveProductTaxonomyListingPath,
} from "@/modules/catalog/storefront-product-breadcrumb.service";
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
import {
  getPurchaseSuggestions,
  type PurchaseSuggestion,
} from "@/modules/catalog/storefront-suggestions.service";
import { listSimilarStorefrontProducts } from "@/modules/catalog/storefront-similar-products.service";
import { listProductReviewsByProductId } from "@/modules/site/leave-review-data.service";
import {
  getJudgemeProductReviews,
  getShopifyProductIdForSku,
} from "@/lib/judgeme/judgeme.server";
import type { Metadata } from "next";
import { inter } from "@/lib/fonts/inter";
import { notFound, redirect } from "next/navigation";
import {
  breadcrumbJsonLd,
  cleanMetaDescription,
  productPageTitle,
  socialMetadata,
} from "@/lib/seo";
import { SITE_URL } from "@/lib/site-url";
import { JsonLd } from "@/components/seo/JsonLd";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/** Sanea los productos embebidos en cada tipo de sugerencia. */
function toPublicSuggestion(
  suggestion: PurchaseSuggestion,
): PurchaseSuggestion {
  if (suggestion.kind === "poe-switch") {
    return {
      ...suggestion,
      options: suggestion.options.map((option) => ({
        ...option,
        product: toPublicStorefrontProduct(option.product),
      })),
    };
  }
  return {
    ...suggestion,
    product: toPublicStorefrontProduct(suggestion.product),
  };
}

export async function pubProductDetailMetadata(
  locale: Locale,
  productSlug: string,
): Promise<Metadata> {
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
  const pageTitle = productPageTitle(displayName);
  return {
    title: { absolute: pageTitle },
    description,
    alternates: { canonical: `/products/${product.slug}` },
    ...socialMetadata({
      title: pageTitle,
      description,
      path: `/products/${product.slug}`,
      image: primaryImage,
    }),
  };
}

export async function ProductDetailPublic({
  locale,
  productSlug,
}: {
  locale: Locale;
  productSlug: string;
}) {
  const { product: rawProduct, fromId } =
    await resolveProductBySlugParam(productSlug);
  if (!rawProduct) notFound();
  if (fromId || rawProduct.slug !== productSlug) {
    redirect(`/products/${rawProduct.slug}`);
  }
  const product = toPublicProductDetail(rawProduct);

  const [
    productReviews,
    similarProducts,
    accessoryProducts,
    breadcrumbPrefix,
    taxonomyBackPath,
    judgemeReviews,
  ] = await Promise.all([
    listProductReviewsByProductId(rawProduct.id),
    listSimilarStorefrontProducts({
      productId: rawProduct.id,
      categoriaId: rawProduct.category_id,
      subcategoryId: rawProduct.subcategory_id,
      marcaId: rawProduct.brand_id,
      tipoProductoId: rawProduct.brand_type_id,
      precio: rawProduct.price_client,
    }),
    listAccessoryStorefrontProducts(rawProduct.id),
    resolveProductDetailBreadcrumbPrefix(rawProduct),
    resolveProductTaxonomyListingPath(rawProduct),
    getJudgemeProductReviews(rawProduct.sku),
  ]);

  const purchaseSuggestions = (
    await getPurchaseSuggestions(rawProduct, accessoryProducts).catch(
      () => [],
    )
  ).map(toPublicSuggestion);

  const seoLocale = locale;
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
      <div className="gc-m-unstick sticky top-[var(--site-header-height)] z-40 h-[var(--site-back-band-height)] border-b border-border/60 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
          <StorefrontProductBackLink
            className={inter.className}
            fromPath={null}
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
        <StorefrontProductDetailView
          product={product}
          priceTier="client"
          initialProductReviews={productReviews}
          similarProducts={toPublicStorefrontProductList(similarProducts)}
          accessoryProducts={toPublicStorefrontProductList(accessoryProducts)}
          purchaseSuggestions={purchaseSuggestions}
          colorVariants={PRODUCT_COLOR_VARIANTS[product.slug] ?? null}
          staticQueryString=""
          judgemeReviews={judgemeReviews}
          judgemeProductId={getShopifyProductIdForSku(rawProduct.sku)}
        />
      </div>
    </main>
  );
}
