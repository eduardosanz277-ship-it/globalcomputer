-- Agrega el servicio y el tipo de propiedad que el cliente selecciona en el
-- formulario de contacto público (selectores obligatorios agregados el
-- 2026-11-28 para segmentar los leads en el CRM GoHighLevel).
--
-- NOTA: esta migración queda en el repo lista para aplicarse en Supabase.
-- Mientras no se aplique, el código del sitio detecta la ausencia de las
-- columnas y guarda los dos valores estructurados al final del mensaje,
-- así que ningún envío se pierde ni el formulario falla.
ALTER TABLE IF EXISTS public.contact_messages
  ADD COLUMN IF NOT EXISTS service text,
  ADD COLUMN IF NOT EXISTS property_type text;

COMMENT ON COLUMN public.contact_messages.service IS
  'Servicio seleccionado en el formulario de contacto: camaras, alarmas, control-acceso u otro.';

COMMENT ON COLUMN public.contact_messages.property_type IS
  'Tipo de propiedad seleccionado en el formulario de contacto: residencial o comercial.';
