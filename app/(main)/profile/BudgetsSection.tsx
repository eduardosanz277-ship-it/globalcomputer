"use client";

import { useI18n } from "@/components/i18n/I18nProvider";
import { cn } from "@/utils/cn";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FileText } from "lucide-react";
import type { CuentaBudget } from "./types";
import { formatOrderCurrency, formatOrderDate } from "./order-utils";

type Props = {
  budgets: CuentaBudget[];
};

/**
 * «Mis presupuestos solicitados»: historial de las cotizaciones
 * enviadas desde «Ya sé lo que necesito», leído de los leads
 * guardados con el correo de la cuenta (ver client-budgets.service).
 */
export function BudgetsSection({ budgets }: Props) {
  const { locale, t } = useI18n();
  const localeTag = locale === "en" ? "en" : "es";

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("profile.budgets.title")}</CardTitle>
        <CardDescription>{t("profile.budgets.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {budgets.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-10 text-center">
            <FileText className="h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="max-w-md text-sm text-muted-foreground">
              {t("profile.budgets.empty")}
            </p>
          </div>
        ) : (
          budgets.map((budget) => (
            <article
              key={budget.id}
              className="rounded-lg border border-border p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {budget.subject}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatOrderDate(budget.createdAt, localeTag)}
                  </p>
                </div>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                    budget.seenByStore
                      ? "border-secondary/60 bg-accent text-accent-foreground"
                      : "border-primary/40 text-primary",
                  )}
                >
                  {budget.seenByStore
                    ? t("profile.budgets.statusSeen")
                    : t("profile.budgets.statusReceived")}
                </span>
              </div>

              {budget.missingReference ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  {t("profile.budgets.missingReference").replace(
                    "{ref}",
                    budget.missingReference,
                  )}
                </p>
              ) : null}

              {budget.items.length > 0 ? (
                <ul className="mt-3 divide-y divide-border/70">
                  {budget.items.map((item, index) => (
                    <li
                      key={`${budget.id}-${index}`}
                      className="flex items-baseline justify-between gap-3 py-2 text-sm"
                    >
                      <span className="min-w-0">
                        {item.sku ? (
                          <>
                            <span className="font-medium text-foreground">
                              {item.sku}
                            </span>{" "}
                          </>
                        ) : null}
                        <span className="text-muted-foreground">
                          {item.name}
                        </span>{" "}
                        <span className="whitespace-nowrap text-foreground">
                          × {item.qty}
                        </span>
                        {item.similarTo ? (
                          <span className="block text-xs font-medium text-accent-foreground">
                            {t("profile.budgets.similarMark").replace(
                              "{ref}",
                              item.similarTo,
                            )}
                          </span>
                        ) : null}
                      </span>
                      <span className="whitespace-nowrap font-medium text-foreground">
                        {formatOrderCurrency(item.subtotal)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}

              {budget.total != null ? (
                <p className="mt-3 flex items-baseline justify-between border-t border-border pt-3 text-sm">
                  <span className="font-semibold text-foreground">
                    {t("profile.budgets.totalLabel")}
                  </span>
                  <span className="text-base font-bold text-primary">
                    {formatOrderCurrency(budget.total)}
                  </span>
                </p>
              ) : null}
              <p className="mt-1 text-xs text-muted-foreground">
                {t("profile.budgets.installNote")}
              </p>
            </article>
          ))
        )}
      </CardContent>
    </Card>
  );
}
