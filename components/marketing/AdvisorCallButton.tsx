"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { buttonVariants } from "@/components/ui/button-variants";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isWithinBusinessHours } from "@/lib/business-hours";
import { SITE_CONTACT_WHATSAPP_URL } from "@/lib/site";
import { cn } from "@/utils/cn";
import { Clock3, MessageCircle } from "lucide-react";
import { useState, type MouseEvent, type ReactNode } from "react";

/**
 * Botón público «Hablar con un asesor» (enlace `tel:` al número de ventas).
 *
 * Dentro del horario laboral (lun–vie 8:00 AM–5:00 PM, hora de Miami) el
 * toque abre la llamada, como siempre. Fuera del horario el toque NO marca:
 * muestra el aviso de fuera de horario con acceso directo a WhatsApp
 * (orden de Jose, 2026-12-01). La hora se evalúa en el cliente, en
 * America/New_York, en el momento exacto del toque (lib/business-hours.ts).
 */
export function AdvisorCallButton({
  phoneTel,
  className,
  ariaLabel,
  children,
}: {
  phoneTel: string;
  className?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  const { locale } = useI18n();
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  const [noticeOpen, setNoticeOpen] = useState(false);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isWithinBusinessHours(new Date())) {
      event.preventDefault();
      setNoticeOpen(true);
    }
  };

  return (
    <>
      <a
        href={`tel:${phoneTel}`}
        onClick={handleClick}
        className={className}
        aria-label={ariaLabel}
      >
        {children}
      </a>
      <Dialog open={noticeOpen} onOpenChange={setNoticeOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock3 className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              {t("Fuera del horario de atención", "Outside business hours")}
            </DialogTitle>
            <DialogDescription className="pt-1 text-[15px] leading-relaxed">
              {t(
                "Gracias por contactarnos. En este momento estamos fuera del horario de atención (lunes a viernes, de 8:00 AM a 5:00 PM, hora de Miami). Las llamadas se reciben dentro de ese mismo horario. Déjanos tu mensaje por WhatsApp y un asesor te responderá al abrir.",
                "Thanks for contacting us. We are currently outside business hours (Monday to Friday, 8:00 AM to 5:00 PM, Miami time). Calls are received during those same hours. Leave us a message on WhatsApp and an advisor will reply when we open.",
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <DialogClose
              className={cn(
                buttonVariants({ variant: "outline" }),
                "rounded-full",
              )}
            >
              {t("Cerrar", "Close")}
            </DialogClose>
            <a
              href={SITE_CONTACT_WHATSAPP_URL}
              target="_blank"
              rel="noreferrer"
              className={cn(buttonVariants(), "gap-2 rounded-full")}
            >
              <MessageCircle className="h-4 w-4 shrink-0" aria-hidden />
              {t("Escríbenos por WhatsApp", "Message us on WhatsApp")}
            </a>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
