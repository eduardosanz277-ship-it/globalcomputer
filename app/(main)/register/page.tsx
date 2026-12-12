"use client";

import Link from "next/link";
import { Building2, ChevronRight, UserRound } from "lucide-react";
import {
  AuthBackToHome,
  AuthBrandHeader,
  AuthCard,
  AuthFooterLinks,
  AuthHeading,
  AuthInlineLinkRow,
  AuthLayout,
} from "@/components/auth";
import { useI18n } from "@/components/i18n/I18nProvider";
import { LANGUAGE_LABEL_KEY, type Locale } from "@/components/i18n/translations";

const choiceCardClass =
  "group flex items-center gap-4 rounded-xl border border-border bg-white px-4 py-4 text-left shadow-sm transition hover:border-[#357fd2]/40 hover:shadow";

export default function RegisterChoicePage() {
  const { locale, t, supportedLocales, setLocale } = useI18n();

  return (
    <AuthLayout>
      <AuthBrandHeader />
      <AuthCard className="px-4 sm:px-8">
        <div className="mb-4 flex justify-end gap-2 text-[11px] uppercase tracking-[0.3em] text-muted-foreground">
          {supportedLocales.map((lang: Locale) => {
            const isActive = lang === locale;
            return (
              <button
                key={lang}
                type="button"
                className={`rounded-full px-3 py-1 transition ${
                  isActive
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-muted/40 text-muted-foreground hover:bg-muted/70"
                }`}
                onClick={() => setLocale(lang)}
                aria-pressed={isActive}
              >
                {t(LANGUAGE_LABEL_KEY[lang])}
              </button>
            );
          })}
        </div>

        <AuthHeading
          title={t("registerChoice.heading.title")}
          description={t("registerChoice.heading.description")}
        />

        <div className="flex flex-col gap-3">
          <Link href="/register/personal" className={choiceCardClass}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#357fd2]/10 text-[#357fd2]">
              <UserRound className="h-5 w-5" strokeWidth={1.8} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-foreground">
                {t("registerChoice.personal.title")}
              </span>
              <span className="block text-sm leading-snug text-muted-foreground">
                {t("registerChoice.personal.description")}
              </span>
            </span>
            <ChevronRight
              className="h-5 w-5 shrink-0 text-[#357fd2]"
              strokeWidth={2}
              aria-hidden
            />
          </Link>

          <Link href="/register/empresa" className={choiceCardClass}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#357fd2]/10 text-[#357fd2]">
              <Building2 className="h-5 w-5" strokeWidth={1.8} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-foreground">
                {t("registerChoice.business.title")}
              </span>
              <span className="block text-sm leading-snug text-muted-foreground">
                {t("registerChoice.business.description")}
              </span>
            </span>
            <ChevronRight
              className="h-5 w-5 shrink-0 text-[#357fd2]"
              strokeWidth={2}
              aria-hidden
            />
          </Link>
        </div>

        <AuthFooterLinks>
          <AuthInlineLinkRow>
            <span>{t("registerChoice.footer.haveAccount")}</span>
            <Link
              href="/login"
              className="font-medium text-primary underline underline-offset-4 hover:text-primary/90"
            >
              {t("registerChoice.footer.signInLink")}
            </Link>
          </AuthInlineLinkRow>
        </AuthFooterLinks>
      </AuthCard>
      <AuthBackToHome />
    </AuthLayout>
  );
}
