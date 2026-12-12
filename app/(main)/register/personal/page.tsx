"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  registerSchema,
  type RegisterSchema,
} from "@/modules/auth/auth.schema";
import { Form } from "@/components/ui/form";
import {
  AuthBrandHeader,
  AuthCard,
  AuthField,
  AuthFooterLinks,
  AuthHeading,
  AuthInlineLinkRow,
  AuthLayout,
  AuthPrimaryButton,
} from "@/components/auth";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useServerAction } from "@/hooks/use-server-action";
import { gcTakeAuthNext } from "@/lib/store-cart";
import { registerAction } from "@/app/(main)/register/actions";
import { useI18n } from "@/components/i18n/I18nProvider";

export default function RegisterPersonalPage() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const form = useForm<RegisterSchema>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      email: "",
      password: "",
      fullName: "",
    },
  });

  const { execute, isPending } = useServerAction(
    async (values: RegisterSchema) => {
      const res = await registerAction(values, locale);
      if (!res.ok) throw new Error(res.message);
      return res;
    },
    {
      successMessage: t("registerPersonal.toast.success"),
      errorMessage: t("registerPersonal.toast.error"),
      // Si vino desde el cartel del carrito, vuelve a su carrito intacto.
      onSuccess: () => router.push(gcTakeAuthNext() ?? "/"),
    },
  );

  const errors = form.formState.errors;

  const onSubmit = (values: RegisterSchema) => {
    execute(values);
  };

  return (
    <AuthLayout>
      <AuthBrandHeader />
      <AuthCard>
        <AuthHeading
          title={t("registerPersonal.heading.title")}
          description={t("registerPersonal.heading.description")}
        />

        <Form form={form} onSubmit={onSubmit} className="space-y-4">
          <AuthField
            name="fullName"
            label={t("registerPersonal.fields.fullName")}
            required
            error={errors.fullName?.message}
          />
          <AuthField
            name="email"
            label={t("registerPersonal.fields.email")}
            type="email"
            required
            error={errors.email?.message}
          />
          <AuthField
            name="password"
            label={t("registerPersonal.fields.password")}
            type="password"
            required
            error={errors.password?.message}
          />
          <AuthPrimaryButton
            type="submit"
            pending={isPending}
            pendingLabel={t("registerPersonal.buttons.pending")}
          >
            {t("registerPersonal.buttons.submit")}
          </AuthPrimaryButton>
        </Form>

        <AuthFooterLinks>
          <AuthInlineLinkRow>
            <span>{t("registerPersonal.footer.haveAccount")}</span>
            <Link
              href="/login"
              className="font-medium text-primary underline underline-offset-4 hover:text-primary/90"
            >
              {t("registerPersonal.footer.signInLink")}
            </Link>
          </AuthInlineLinkRow>
          <AuthInlineLinkRow>
            <span>{t("registerPersonal.footer.businessPrompt")}</span>
            <Link
              href="/register/empresa"
              className="font-medium text-primary underline underline-offset-4 hover:text-primary/90"
            >
              {t("registerPersonal.footer.businessLink")}
            </Link>
          </AuthInlineLinkRow>
        </AuthFooterLinks>
      </AuthCard>
    </AuthLayout>
  );
}
