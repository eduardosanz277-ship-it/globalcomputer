import { NextResponse } from "next/server";
import { z } from "zod";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
} from "@/components/i18n/translations";
import type { Locale } from "@/components/i18n/translations";
import { translate } from "@/lib/i18n/get-translation";
import { isSameOriginFormRequest } from "@/lib/http/same-origin";
import {
  ChatRateLimitError,
  handleChatMessage,
} from "@/modules/chat/chat.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// El historial lo construye el propio widget con las respuestas íntegras
// del asistente, que superan con facilidad los 1.000 caracteres (listas de
// productos). Rechazar por ese tope rompía todo segundo turno, así que el
// contenido del historial se TRUNCA al límite del servicio en vez de
// invalidar la petición completa.
const historyContentSchema = z
  .string()
  .min(1)
  .transform((value) => value.slice(0, 1000));

const chatRequestSchema = z.object({
  sessionId: z.string().min(8).max(64),
  locale: z.enum(["es", "en"]).optional(),
  message: z.string().min(1).max(1000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: historyContentSchema,
        // SKU de los productos enseñados con ese turno del asistente,
        // en orden de pantalla: la memoria exacta de «qué se le
        // mostró» con la que el servidor resuelve referencias como
        // «la segunda» sin adivinar desde la prosa.
        shownSkus: z.array(z.string().min(1).max(80)).max(8).optional(),
      }),
    )
    .max(40)
    .optional(),
});

function parseLocale(value: string | undefined): Locale {
  if (value && SUPPORTED_LOCALES.includes(value as Locale)) {
    return value as Locale;
  }
  return DEFAULT_LOCALE;
}

export async function POST(req: Request) {
  if (!isSameOriginFormRequest(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json(
      { error: "El cuerpo de la solicitud debe ser JSON válido." },
      { status: 400 },
    );
  }

  const parsed = chatRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos no válidos para el chat." },
      { status: 400 },
    );
  }

  const locale = parseLocale(parsed.data.locale);

  try {
    const result = await handleChatMessage(req, {
      sessionId: parsed.data.sessionId,
      locale,
      message: parsed.data.message,
      history: parsed.data.history ?? [],
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ChatRateLimitError) {
      return NextResponse.json(
        { error: translate(locale, "storefront.chat.rateLimited"), code: "RATE_LIMIT" as const },
        { status: 429 },
      );
    }
    console.error("[api/chat] failed", error);
    return NextResponse.json(
      { error: translate(locale, "storefront.chat.error") },
      { status: 500 },
    );
  }
}
