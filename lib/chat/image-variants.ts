/**
 * Variantes de recorte central de la foto del cliente para la búsqueda por
 * foto (lado cliente, navegador). Las fotos reales de cliente no son la
 * foto limpia del catálogo: son la CAJA del producto en un estante, un
 * pantallazo de una ficha, el equipo instalado con fondo cargado. En esos
 * casos el producto ocupa el centro del encuadre y el embedding de la
 * imagen completa queda dominado por el entorno (medido 2026-12-06: la
 * caja PTZ de Jose puntuaba 0.77 y el pantallazo de un kit 0.64 contra el
 * índice, por debajo del umbral fuerte de 0.85, y la búsqueda volvía
 * vacía teniendo el producto).
 *
 * El cliente genera DOS recortes centrales (80% y 65% del encuadre, que es
 * donde el cliente centra lo que fotografía) y los envía junto a la foto
 * completa; el servidor los embebe SOLO si la imagen completa no alcanza
 * una coincidencia fuerte, y fusiona por máximo por producto. Los
 * recortes más cerrados (50%/35%) se midieron y se descartaron: al entrar
 * dentro del producto inflan parecidos de otra unidad (un kit de 8
 * turrets puntuaba 0.90 contra el kit equivocado) y degradan las fotos
 * limpias.
 *
 * Si el navegador no puede generar los recortes, se envía solo la foto
 * completa y el servidor degrada con elegancia (modo débil sin recortes).
 */

const CROP_SCALES: Array<{ field: string; scale: number }> = [
  { field: "photo_c80", scale: 0.8 },
  { field: "photo_c65", scale: 0.65 },
];

const MAX_VARIANT_DIMENSION = 1280;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image load failed"));
    };
    img.src = url;
  });
}

async function centerCropBlob(
  img: HTMLImageElement,
  scale: number,
): Promise<Blob | null> {
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  if (!srcW || !srcH) return null;
  const cropW = Math.round(srcW * scale);
  const cropH = Math.round(srcH * scale);
  const sx = Math.round((srcW - cropW) / 2);
  const sy = Math.round((srcH - cropH) / 2);
  const ratio = Math.min(1, MAX_VARIANT_DIMENSION / Math.max(cropW, cropH));
  const outW = Math.max(1, Math.round(cropW * ratio));
  const outH = Math.max(1, Math.round(cropH * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, outW, outH);
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.88),
  );
}

/**
 * Agrega al FormData la foto original («photo») y, si el navegador puede,
 * sus recortes centrales («photo_c80», «photo_c65»). Nunca lanza: la
 * búsqueda sigue siendo válida sin recortes.
 */
export async function appendPhotoWithCenterCrops(
  form: FormData,
  file: File,
): Promise<void> {
  form.append("photo", file);
  try {
    const img = await loadImage(file);
    for (const { field, scale } of CROP_SCALES) {
      try {
        const blob = await centerCropBlob(img, scale);
        if (blob) form.append(field, blob, `${field}.jpg`);
      } catch {
        // Un recorte que falla no bloquea la búsqueda.
      }
    }
  } catch {
    // Sin recortes: el servidor trabaja solo con la foto completa.
  }
}
