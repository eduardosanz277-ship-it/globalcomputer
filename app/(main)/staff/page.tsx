import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StaffConsole } from "@/components/staff/StaffConsole";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { getRealUserService } from "@/modules/auth/auth.service";

export const dynamic = "force-dynamic";

/**
 * Consola de la cuenta especial del personal. No existe ningún enlace
 * a esta página en todo el sitio: se llega solo tras entrar por el
 * login normal con un correo que administración provisionó con el rol
 * del personal. Cualquier otra sesión se devuelve a la portada, sin
 * ninguna señal de que esta página existe.
 */
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return {
    title: locale === "en" ? "Staff console" : "Consola del personal",
    robots: { index: false, follow: false },
  };
}

export default async function StaffPage() {
  const realUser = await getRealUserService();
  if (!realUser?.isStaff) {
    redirect("/");
  }
  const locale = await getServerLocale();

  return (
    <div className="min-h-[60vh] bg-[#f5f8fa]">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        <h1 className="text-[26px] font-bold tracking-tight text-foreground sm:text-[30px]">
          {locale === "en" ? "Staff console" : "Consola del personal"}
        </h1>
        <p className="mt-1 text-[15px] text-muted-foreground">
          {locale === "en"
            ? `Signed in as ${realUser.email}. From here you manage client accounts: enter an account, build their orders and create new accounts.`
            : `Entraste como ${realUser.email}. Desde aquí gestionas las cuentas de los clientes: entrar a una cuenta, montar sus órdenes y crear cuentas nuevas.`}
        </p>
        <div className="mt-5">
          <StaffConsole />
        </div>
      </div>
    </div>
  );
}
