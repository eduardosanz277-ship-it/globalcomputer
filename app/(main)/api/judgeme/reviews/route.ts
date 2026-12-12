/**
 * Envío de reseñas de producto hacia Judge.me (integración headless,
 * 2026-12-12). El navegador nunca ve el token: el POST a la API v1 de
 * Judge.me sale de este route handler con `submitJudgemeReview`.
 *
 * Judge.me crea la reseña como reseña web y le envía al reseñante su
 * correo de verificación (ajuste de la tienda:
 * `review_verification_email_status=always`); la reseña se publica
 * cuando el cliente confirma. Aquí no se crea ninguna reseña de prueba
 * ni de relleno: solo se reenvía lo que un visitante real envía.
 */
import { NextResponse } from "next/server";
import {
  getShopifyProductIdForSku,
  submitJudgemeReview,
} from "@/lib/judgeme/judgeme.server";

export const dynamic = "force-dynamic";

const MAX_NAME = 120;
const MAX_TITLE = 200;
const MAX_BODY = 4000;

function isPlausibleEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_json" },
      { status: 400 },
    );
  }
  const data = (payload ?? {}) as Record<string, unknown>;
  const sku = typeof data.sku === "string" ? data.sku.trim() : "";
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const email = typeof data.email === "string" ? data.email.trim() : "";
  const title =
    typeof data.title === "string" ? data.title.trim().slice(0, MAX_TITLE) : "";
  const body = typeof data.body === "string" ? data.body.trim() : "";
  const rating =
    typeof data.rating === "number" ? Math.round(data.rating) : NaN;

  const shopifyId = getShopifyProductIdForSku(sku);
  if (!shopifyId) {
    return NextResponse.json(
      { ok: false, error: "unknown_product" },
      { status: 400 },
    );
  }
  if (
    !name ||
    name.length > MAX_NAME ||
    !isPlausibleEmail(email) ||
    !body ||
    body.length > MAX_BODY ||
    !Number.isFinite(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    return NextResponse.json(
      { ok: false, error: "invalid_fields" },
      { status: 400 },
    );
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  const ip = forwardedFor?.split(",")[0]?.trim() || null;

  const result = await submitJudgemeReview({
    shopifyId,
    name,
    email,
    rating,
    title: title || null,
    body,
    ip,
  });

  if (result.ok) {
    return NextResponse.json({ ok: true });
  }
  if (result.status === 422 || result.status === 400) {
    return NextResponse.json(
      { ok: false, error: "judgeme_rejected" },
      { status: 422 },
    );
  }
  return NextResponse.json(
    { ok: false, error: "judgeme_unavailable" },
    { status: 502 },
  );
}
