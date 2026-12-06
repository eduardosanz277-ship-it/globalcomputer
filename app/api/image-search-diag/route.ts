import { NextResponse } from "next/server";
import { diagnoseImageSearch } from "@/modules/chat/image-search.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Ruta de diagnóstico TEMPORAL de la búsqueda por foto (2026-12-06,
 * incidente n.º 3): devuelve la lectura por visión, la fusión por
 * vistas hasta el piso del RPC y las coincidencias por texto para
 * medir la batería de Jose con los archivos originales. Protegida por
 * un token que debe igualar la clave de servicio del servidor (nunca
 * sale de Vercel). Se elimina en cuanto la batería pasa.
 */
export async function POST(req: Request) {
  const token = req.headers.get("x-diag-token");
  const expected = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!expected || !token || token !== expected) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Bad form" }, { status: 400 });
  }
  const file = form.get("photo");
  if (!(file instanceof File) || !ALLOWED_TYPES.has(file.type) || file.size > MAX_PHOTO_BYTES) {
    return NextResponse.json({ error: "Bad photo" }, { status: 400 });
  }
  const watchRaw = form.get("watch");
  const watchSkus =
    typeof watchRaw === "string" && watchRaw.trim()
      ? watchRaw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12)
      : undefined;
  const cosineRaw = form.get("cosine");
  const cosineSkus =
    typeof cosineRaw === "string" && cosineRaw.trim()
      ? cosineRaw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12)
      : undefined;

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await diagnoseImageSearch({
      base64: buffer.toString("base64"),
      mimeType: file.type,
      watchSkus,
      cosineSkus,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[api/image-search-diag] failed", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "diag failed" },
      { status: 500 },
    );
  }
}
