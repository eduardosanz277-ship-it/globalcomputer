-- Chatbot de la tienda: registro de conversaciones y mensajes para que Jose
-- pueda revisar qué preguntan los clientes. Migración ADITIVA: no toca
-- ninguna tabla existente. Solo el servidor (service role) lee y escribe;
-- el widget habla siempre con /api/chat, nunca directo con la base.
-- Idempotente: se puede reejecutar sin efectos secundarios.

CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id text NOT NULL,
  locale text NOT NULL DEFAULT 'es',
  visitor_name text,
  visitor_email text,
  visitor_phone text,
  lead_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_conversations_session
  ON public.chat_conversations (session_id);

CREATE INDEX IF NOT EXISTS idx_chat_conversations_created
  ON public.chat_conversations (created_at DESC);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL
    REFERENCES public.chat_conversations (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation
  ON public.chat_messages (conversation_id, created_at);

DO $$
BEGIN
  IF to_regclass('public.chat_conversations') IS NOT NULL THEN
    ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.chat_conversations FROM anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_conversations TO service_role;
  END IF;
  IF to_regclass('public.chat_messages') IS NOT NULL THEN
    ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.chat_messages FROM anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_messages TO service_role;
  END IF;
END $$;
