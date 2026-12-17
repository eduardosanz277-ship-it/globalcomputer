import type { Locale } from "@/components/i18n/translations";

export type UserRole = "CLIENT" | "BUSINESS" | "ADMIN";

/** Solo aplica a `role === "BUSINESS"`; en otros roles es `null`. */
export type BusinessRegistrationStatus = "pending" | "approved" | "rejected";

export interface AuthCredentials {
  email: string;
  password: string;
}

export interface RegisterPayload extends AuthCredentials {
  fullName: string;
}

/** Registro empresa: sin contraseña; acceso solo por OTP tras aprobación admin. */
export interface RegisterBusinessPayload {
  businessName: string;
  phone?: string;
  email: string;
  employerIdentificationNumber: string;
  /** Locale de la UI al registrarse; se usa en los correos de solicitud y aprobación. */
  locale?: Locale;
}

/** Empleado que está actuando por la cuenta de un cliente (súper cuenta). */
export interface StaffActingAsContext {
  staffId: string;
  staffEmail: string;
  staffName: string | null;
}

export interface SessionUser {
  id: string;
  email: string;
  role: UserRole;
  fullName?: string | null;
  businessRegistrationStatus?: BusinessRegistrationStatus | null;
  /**
   * Personal de la tienda. Se resuelve SOLO desde `app_metadata.role`
   * de Auth (ver `lib/staff-act-as.ts`); el perfil nunca lo guarda
   * (la tabla `profiles` solo admite CLIENT, BUSINESS y ADMIN).
   */
  isStaff?: boolean;
  /**
   * Si el personal está actuando por un cliente, la sesión efectiva ES
   * la del cliente (id, correo, rol y precios son los suyos) y este
   * campo guarda qué empleado lo está haciendo, para la auditoría.
   * En cualquier otra sesión es `null`/ausente.
   */
  actingAs?: StaffActingAsContext | null;
}

