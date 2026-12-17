"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Franja permanente del modo «actuando por el cliente» de la cuenta
 * especial del personal. SOLO la ve el empleado en su propia sesión
 * (la sesión efectiva es la del cliente y trae `actingAs`); ningún
 * cliente la ve jamás en su cuenta.
 */
export function ActAsBanner({
  clientName,
  clientEmail,
}: {
  clientName: string;
  clientEmail: string;
}) {
  const { locale } = useI18n();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  const label =
    locale === "en"
      ? `You are acting on behalf of ${clientName || clientEmail} (${clientEmail}). Everything you do is recorded in their account.`
      : `Estás actuando por la cuenta de ${clientName || clientEmail} (${clientEmail}). Todo lo que hagas queda registrado en su cuenta.`;

  async function exit() {
    if (leaving) return;
    setLeaving(true);
    try {
      await fetch("/api/staff/act-as", { method: "DELETE" });
    } catch {
      // Aunque falle la red, el refresco reconcilia la sesión.
    }
    router.push("/staff");
    router.refresh();
  }

  return (
    <div className="sticky top-0 z-[95] bg-primary text-primary-foreground shadow-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 py-2 text-center sm:justify-between sm:text-left">
        <p className="text-[13px] font-medium leading-snug">{label}</p>
        <button
          type="button"
          onClick={() => void exit()}
          disabled={leaving}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-[13px] font-semibold transition hover:bg-white/25 disabled:opacity-60"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden />
          {locale === "en" ? "Exit this account" : "Salir de esta cuenta"}
        </button>
      </div>
    </div>
  );
}
