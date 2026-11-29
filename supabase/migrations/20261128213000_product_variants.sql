-- Variantes comprables de un producto (kits configurables): cada variante es
-- una combinación de opciones (cantidad de cámaras, disco duro, modelo de
-- cámara) con su propio SKU, precios y stock. El SKU de la variante es el que
-- se resuelve contra Shopify en el checkout; el producto conserva su SKU base
-- y su `price_client` como precio «desde».
--
-- Decisión de Jose (2026-11-28): los 64 kits multivariante del Lote 2 se
-- venden como productos CON OPCIONES que el cliente configura.
--
-- NOTA: esta migración queda en el repo lista para aplicarse en Supabase.
-- Mientras no se aplique, el código del sitio detecta la ausencia de la tabla
-- y trata todo producto como producto simple (sin variantes), así que la
-- tienda sigue funcionando igual que hoy.
CREATE TABLE IF NOT EXISTS public.product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sku text NOT NULL,
  option_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  price_client numeric(12, 2) NOT NULL DEFAULT 0,
  price_business numeric(12, 2) NOT NULL DEFAULT 0,
  stock int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_variants_sku
  ON public.product_variants (sku);

CREATE INDEX IF NOT EXISTS idx_product_variants_product_id
  ON public.product_variants (product_id);

DROP TRIGGER IF EXISTS set_updated_at_product_variants ON public.product_variants;
CREATE TRIGGER set_updated_at_product_variants
  BEFORE UPDATE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;

-- Lectura pública de variantes activas (vitrina sin sesión, mismo criterio
-- que marcas y tipos en 20260327100000) y lectura con sesión.
DROP POLICY IF EXISTS "product_variants_select_anon" ON public.product_variants;
CREATE POLICY "product_variants_select_anon"
  ON public.product_variants
  FOR SELECT
  TO anon
  USING (active = true);

DROP POLICY IF EXISTS "product_variants_select" ON public.product_variants;
CREATE POLICY "product_variants_select"
  ON public.product_variants
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "product_variants_all_admin" ON public.product_variants;
CREATE POLICY "product_variants_all_admin"
  ON public.product_variants
  FOR ALL
  USING (is_admin());

-- La tabla se crea después de los GRANT globales de 20250117100005:
-- permisos explícitos, mismo criterio que site_reviews (20260416120000).
GRANT SELECT ON public.product_variants TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_variants TO authenticated;
GRANT ALL ON public.product_variants TO service_role;

COMMENT ON TABLE public.product_variants IS
  'Variantes comprables de productos configurables (kits): una fila por combinación de opciones, con SKU propio que se resuelve en Shopify.';

COMMENT ON COLUMN public.product_variants.option_values IS
  'Opciones de la variante en JSON con claves canónicas: cameras, hardDrive, cameraModel. Ej.: {"cameras": "4", "hardDrive": "2TB", "cameraModel": "DS-2CD2047G2-LU"}.';

COMMENT ON COLUMN public.product_variants.sku IS
  'SKU único de la variante; es el que el checkout resuelve contra la variante de Shopify.';
