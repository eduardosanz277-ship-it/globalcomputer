"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { formatClientError } from "@/lib/errors/format-client-error";
import { Loader2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "react-toastify";

/**
 * Cancelar una orden de recogida pendiente (revisión UX 2026-12-15):
 * dos pasos, primero el botón y después la confirmación en línea; el
 * servidor exige dueño, marca de recogida y estado pendiente.
 */
export function CancelPickupOrderButton({
  orderId,
  onCancelled,
}: {
  orderId: string;
  onCancelled?: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleCancel() {
    if (pending) return;
    setPending(true);
    try {
      const res = await fetch("/api/site-orders/pickup/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? t("profile.pickupCancel.toastError"));
      }
      onCancelled?.();
      router.refresh();
    } catch (e) {
      toast.error(
        formatClientError(e, t, {
          errorMessage: t("profile.pickupCancel.toastError"),
        }),
      );
      setPending(false);
      setConfirming(false);
    }
  }

  if (!confirming) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-2 rounded-full border-red-300 px-4 text-red-700 hover:bg-red-50 hover:text-red-800"
        onClick={() => setConfirming(true)}
      >
        <XCircle className="h-4 w-4" aria-hidden />
        {t("profile.pickupCancel.button")}
      </Button>
    );
  }

  return (
    <div className="w-full space-y-2.5 rounded-xl border border-red-200 bg-red-50/60 px-4 py-3">
      <p className="text-sm leading-relaxed text-foreground">
        {t("profile.pickupCancel.confirmPrompt")}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="destructive"
          className="rounded-full px-4"
          disabled={pending}
          onClick={() => void handleCancel()}
        >
          {pending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
              {t("profile.pickupCancel.cancelling")}
            </>
          ) : (
            t("profile.pickupCancel.confirmYes")
          )}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-full px-4"
          disabled={pending}
          onClick={() => setConfirming(false)}
        >
          {t("profile.pickupCancel.confirmNo")}
        </Button>
      </div>
    </div>
  );
}
