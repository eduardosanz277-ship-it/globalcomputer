import { formatUsd } from "@/components/store/store-cart-format";
import { formatStoreOrderDateTime } from "@/lib/store-order-datetime";

// Ronda UI 3 (2026-12-15): confirmado y envío en dos intensidades de la
// familia del primary (#357fd2), igual que las insignias corregidas en
// UI-9 (panel de invitado) y UI2-2 (línea de tiempo); fuera sky y violeta,
// que eran el último resto fuera de paleta en superficies de cliente.
export const orderStatusStyles: Record<string, string> = {
  pending: "bg-slate-50 text-slate-700 border border-slate-200",
  confirmed: "bg-[#357fd2]/10 text-[#2f6db3] border border-[#357fd2]/30",
  processing: "bg-amber-50 text-amber-700 border border-amber-200",
  shipping: "bg-[#357fd2]/5 text-[#2f6db3] border border-[#357fd2]/20",
  completed: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  cancelled: "bg-red-50 text-red-700 border border-red-200",
  /** Legado (por si quedan datos sin migrar en cliente). */
  confirmada: "bg-[#357fd2]/10 text-[#2f6db3] border border-[#357fd2]/30",
  procesando: "bg-amber-50 text-amber-700 border border-amber-200",
  enviando: "bg-[#357fd2]/5 text-[#2f6db3] border border-[#357fd2]/20",
  completada: "bg-emerald-50 text-emerald-700 border border-emerald-200",
};

export function formatOrderDate(
  iso: string | null | undefined,
  localeTag: "es" | "en" = "es",
): string {
  return formatStoreOrderDateTime(iso, localeTag) ?? "—";
}

export function formatOrderCurrency(
  value: number,
  _localeTag?: "es" | "en",
): string {
  return formatUsd(value);
}
