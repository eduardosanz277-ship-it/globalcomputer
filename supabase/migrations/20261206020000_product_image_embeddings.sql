-- Búsqueda por foto (fase 2): embeddings de la foto principal de cada
-- producto activo para buscar por similitud visual con pgvector.
-- Migración ADITIVA: no toca ninguna tabla existente. Solo el servidor
-- (service role) lee y escribe. Idempotente.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.product_image_embeddings (
  product_id uuid PRIMARY KEY
    REFERENCES public.products (id) ON DELETE CASCADE,
  embedding vector(1024) NOT NULL,
  model text NOT NULL,
  source_image_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_image_embeddings_hnsw
  ON public.product_image_embeddings USING hnsw (embedding vector_cosine_ops);

DO $$
BEGIN
  IF to_regclass('public.product_image_embeddings') IS NOT NULL THEN
    ALTER TABLE public.product_image_embeddings ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.product_image_embeddings FROM anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_image_embeddings TO service_role;
  END IF;
END $$;

-- Vecinos más cercanos SOLO entre productos activos, por encima del umbral
-- de similitud coseno. Devuelve TODAS las coincidencias (hasta p_limit),
-- ordenadas de mayor a menor parecido: el corte visual lo decide la
-- interfaz con «ver más», nunca un corte silencioso aquí.
CREATE OR REPLACE FUNCTION public.match_product_images(
  p_embedding vector(1024),
  p_min_similarity double precision DEFAULT 0.7,
  p_limit integer DEFAULT 100
)
RETURNS TABLE (product_id uuid, similarity double precision)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT
    e.product_id,
    1 - (e.embedding <=> p_embedding) AS similarity
  FROM public.product_image_embeddings e
  JOIN public.products p ON p.id = e.product_id AND p.active = true
  WHERE 1 - (e.embedding <=> p_embedding) >= p_min_similarity
  ORDER BY e.embedding <=> p_embedding ASC
  LIMIT p_limit;
$$;

REVOKE EXECUTE ON FUNCTION public.match_product_images(vector, double precision, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_product_images(vector, double precision, integer)
  TO service_role;
