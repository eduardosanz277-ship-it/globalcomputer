import type { Locale } from "@/components/i18n/translations";
import { sendLoginOtpEmail } from "@/lib/email/sendLoginOtpEmail";
import { cookies } from "next/headers";
import { getPublicSiteContact } from "@/lib/site-contact.server";
import { translate } from "@/lib/i18n/get-translation";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import {
  AuthCredentials,
  RegisterBusinessPayload,
  RegisterPayload,
  SessionUser,
} from "./auth.types";
import {
  extractErrorMessage,
  isNetworkActionError,
} from "@/lib/errors/network-action-error";
import {
  isStaffAppMetadata,
  parseActAsCookieValue,
  STAFF_ACT_AS_COOKIE,
} from "@/lib/staff-act-as";
import { rethrowTaggingNetworkError } from "@/lib/errors/rsc-network-error";
import { REGISTER_BUSINESS_ERROR } from "./auth.errors";

/** Errores típicos de Auth al crear usuario con email ya registrado. */
export function mapAuthAdminDuplicateEmail(error: unknown): Error {
  const msg =
    (error instanceof Error ? error.message : String(error)).toLowerCase();
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  if (
    code === "email_exists" ||
    code === "email_address_not_unique" ||
    msg.includes("already been registered") ||
    msg.includes("already registered") ||
    msg.includes("user already registered") ||
    msg.includes("email address is already") ||
    (msg.includes("duplicate") &&
      (msg.includes("email") || msg.includes("users_email")))
  ) {
    return new Error(REGISTER_BUSINESS_ERROR.DUPLICATE_EMAIL);
  }
  const message = extractErrorMessage(error);
  return error instanceof Error && message === error.message.trim()
    ? error
    : new Error(message || "Auth error", { cause: error });
}

function isPostgresUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { code?: string; message?: string };
  return (
    e.code === "23505" ||
    (e.message ?? "").toLowerCase().includes("duplicate key") ||
    (e.message ?? "").toLowerCase().includes("unique constraint")
  );
}

const OTP_COOLDOWN_SECONDS = 60;

async function loginOtpAuthTemplateData(locale: Locale) {
  const contact = await getPublicSiteContact();
  return {
    locale,
    year: String(new Date().getFullYear()),
    support_email: contact.email,
    support_phone: contact.phoneDisplay,
    support_phone_tel: contact.phoneTel,
  };
}

function isRefreshTokenNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; message?: unknown; status?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const message = typeof e.message === "string" ? e.message : "";
  const status = typeof e.status === "number" ? e.status : NaN;
  return (
    code === "refresh_token_not_found" ||
    (Number.isFinite(status) && status === 400 && /invalid refresh token/i.test(message)) ||
    /refresh token not found/i.test(message)
  );
}

export async function repoGetOtpCooldown(email: string): Promise<Date | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("otp_resend_locks")
    .select("blocked_until")
    .eq("email", normalizedEmail)
    .maybeSingle();
  if (error) {
    console.error("repoGetOtpCooldown:", error.message);
    return null;
  }
  return data?.blocked_until ? new Date(data.blocked_until) : null;
}

export async function repoUpsertOtpCooldown(email: string, blockedUntil: Date) {
  const normalizedEmail = email.trim().toLowerCase();
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("otp_resend_locks")
    .upsert(
      {
        email: normalizedEmail,
        blocked_until: blockedUntil.toISOString(),
      },
      { onConflict: "email" },
    );
  if (error) {
    console.error("repoUpsertOtpCooldown:", error.message);
  }
}

export async function repoLogin(credentials: AuthCredentials) {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.auth.signInWithPassword({
    email: credentials.email,
    password: credentials.password,
  });

  if (error) throw error;
  return data;
}

function isAuthUserNotFoundError(error: unknown): boolean {
  const obj = error && typeof error === "object" ? error : null;
  const code =
    obj && "code" in obj ? String((obj as { code?: unknown }).code ?? "") : "";
  const status =
    obj && "status" in obj ? Number((obj as { status?: unknown }).status) : NaN;
  const message = (
    error instanceof Error ? error.message : String(error ?? "")
  ).toLowerCase();
  return (
    code === "user_not_found" ||
    status === 404 ||
    message.includes("user not found") ||
    message.includes("unable to find user")
  );
}

async function persistLoginLocaleForExistingUser(
  email: string,
  locale: Locale,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.rpc("set_auth_user_login_locale", {
    check_email: email,
    login_locale: locale,
  });
  if (error) {
    console.error("set_auth_user_login_locale:", error.message);
  }
}

async function generateLoginEmailOtp(
  email: string,
  locale: Locale,
): Promise<{ token: string; userId: string | null }> {
  const admin = createSupabaseAdminClient();
  const templateData = await loginOtpAuthTemplateData(locale);
  const first = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { data: templateData },
  });

  if (!first.error) {
    const token = first.data.properties?.email_otp?.trim();
    if (!token) {
      throw new Error("No se pudo generar el código");
    }
    const user = first.data.user;
    if (
      user?.id &&
      (user.user_metadata?.locale !== templateData.locale ||
        String(user.user_metadata?.year ?? "") !== templateData.year)
    ) {
      await admin.auth.admin.updateUserById(user.id, {
        user_metadata: { ...(user.user_metadata ?? {}), ...templateData },
      });
    }
    return { token, userId: user?.id ?? null };
  }

  if (!isAuthUserNotFoundError(first.error)) {
    throw first.error;
  }

  const created = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { ...(await loginOtpAuthTemplateData(locale)), role: "CLIENT" },
  });
  if (created.error) {
    const mapped = mapAuthAdminDuplicateEmail(created.error);
    if (mapped.message !== REGISTER_BUSINESS_ERROR.DUPLICATE_EMAIL) {
      throw mapped;
    }
  }

  const second = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { data: templateData },
  });
  const token = second.data.properties?.email_otp?.trim();
  if (second.error || !token) {
    throw second.error ?? new Error("No se pudo generar el código");
  }
  return { token, userId: created.data.user?.id ?? second.data.user?.id ?? null };
}

/**
 * Passwordless: envía un código OTP (tipo email) y crea el usuario si no existe.
 * El contenido del correo usa el locale de la UI en el momento del login.
 */
export async function repoSignInWithOtp(email: string, locale: Locale) {
  const normalizedEmail = email.trim().toLowerCase();
  const blockUntil = await repoGetOtpCooldown(normalizedEmail);
  const now = Date.now();
  if (blockUntil && blockUntil.getTime() > now) {
    const remainingSeconds = Math.ceil((blockUntil.getTime() - now) / 1000);
    const timeLabel =
      remainingSeconds === 1
        ? translate(locale, "login.cooldown.oneSecond")
        : translate(locale, "login.cooldown.multipleSeconds").replace(
          "{seconds}",
          String(remainingSeconds),
        );
    throw new Error(
      translate(locale, "login.cooldown.recentlySent").replace(
        "{time}",
        timeLabel,
      ),
    );
  }

  await persistLoginLocaleForExistingUser(normalizedEmail, locale);

  if (process.env.RESEND_API_KEY?.trim()) {
    const { token, userId } = await generateLoginEmailOtp(normalizedEmail, locale);

    let recipientName: string | null = null;
    if (userId) {
      const admin = createSupabaseAdminClient();
      const { data: profileData } = await admin
        .from("profiles")
        .select("full_name")
        .eq("id", userId)
        .maybeSingle();
      recipientName = profileData?.full_name?.trim() || null;
    }

    const { sent } = await sendLoginOtpEmail({
      to: normalizedEmail,
      token,
      locale,
      name: recipientName,
    });
    if (!sent) {
      throw new Error("No se pudo enviar el código");
    }
  } else {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: normalizedEmail,
      options: {
        shouldCreateUser: true,
        data: await loginOtpAuthTemplateData(locale),
      },
    });
    if (error) throw error;
  }

  const nextBlock = new Date(now + OTP_COOLDOWN_SECONDS * 1000);
  await repoUpsertOtpCooldown(normalizedEmail, nextBlock);
}

export async function repoVerifyEmailOtp(email: string, token: string) {
  const supabase = await createSupabaseServerClient();
  const prefersMagicLink =
    token.includes(".") || token.length > 60 || /-/g.test(token);

  const attemptTypes = prefersMagicLink
    ? ["magiclink", "email"]
    : ["email", "magiclink"];

  let lastError: Error | null = null;
  for (const type of attemptTypes) {
    try {
      const { error } = await supabase.auth.verifyOtp({
        email,
        token,
        type: type as Parameters<
          typeof supabase.auth.verifyOtp
        >[0]["type"],
      } as Parameters<typeof supabase.auth.verifyOtp>[0]);
      if (!error) return;
      lastError = error;
    } catch (error) {
      if (error instanceof Error) {
        lastError = error;
      } else {
        lastError = new Error(String(error));
      }
    }
  }

  if (!lastError) {
    throw new Error("Token inválido");
  }
  throw lastError;
}

export async function repoRegister(payload: RegisterPayload) {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.auth.signUp({
    email: payload.email,
    password: payload.password,
    options: {
      data: {
        full_name: payload.fullName,
        role: "CLIENT",
      },
    },
  });

  if (error) throw error;
  return data;
}

/**
 * Alta empresa sin contraseña: creación en Auth con service role (no abre sesión en el cliente).
 * El trigger `handle_new_user` deja el perfil en `pending` hasta aprobación admin.
 */
export async function repoRegisterBusiness(payload: RegisterBusinessPayload) {
  const admin = createSupabaseAdminClient();

  const email = payload.email.trim().toLowerCase();
  const ein = payload.employerIdentificationNumber.trim();

  const { data: existingEin, error: einCheckError } = await admin
    .from("profiles")
    .select("id")
    .eq("employer_identification_number", ein)
    .maybeSingle();

  if (einCheckError) throw einCheckError;
  if (existingEin) {
    throw new Error(REGISTER_BUSINESS_ERROR.DUPLICATE_EIN);
  }

  const meta: Record<string, string> = {
    full_name: payload.businessName.trim(),
    role: "BUSINESS",
    employer_identification_number: ein,
    employerIdentificationNumber: ein,
  };
  if (payload.locale === "es" || payload.locale === "en") {
    meta.locale = payload.locale;
    meta.year = String(new Date().getFullYear());
  }
  if (payload.phone?.trim()) {
    const p = payload.phone.trim();
    meta.phone = p;
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    app_metadata: {
      role: "BUSINESS",
    },
    user_metadata: meta,
  });

  if (error) throw mapAuthAdminDuplicateEmail(error);
  const userId = data.user?.id;
  if (!userId) {
    throw new Error(REGISTER_BUSINESS_ERROR.USER_CREATE_FAILED);
  }

  // El trigger en auth.users debería insertar en profiles; si no existe (migración ausente,
  // fallo del trigger, etc.) solo UPDATE no crea fila. upsert garantiza fila en profiles.
  const phoneTrim = payload.phone?.trim() ?? "";
  const profileRow = {
    id: userId,
    full_name: payload.businessName.trim(),
    phone: phoneTrim || null,
    employer_identification_number: ein,
    role: "BUSINESS" as const,
    business_registration_status: "pending" as const,
  };

  const { data: savedProfile, error: profileError } = await admin
    .from("profiles")
    .upsert(profileRow, { onConflict: "id" })
    .select("id")
    .single();

  if (profileError) {
    if (isPostgresUniqueViolation(profileError)) {
      await admin.auth.admin.deleteUser(userId);
      throw new Error(REGISTER_BUSINESS_ERROR.DUPLICATE_EIN);
    }
    throw profileError;
  }
  if (!savedProfile?.id) {
    await admin.auth.admin.deleteUser(userId);
    throw new Error(REGISTER_BUSINESS_ERROR.PROFILE_SAVE_FAILED);
  }

  return data;
}

function normalizeRole(
  raw: string | undefined | null
): SessionUser["role"] | null {
  if (raw === "ADMIN" || raw === "BUSINESS" || raw === "CLIENT") return raw;
  return null;
}

type CookieAuthUser = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
};

const AUTH_COOKIE_CHUNK = /^(sb-.+-auth-token)(?:\.(\d+))?$/;

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    "=",
  );
  return Buffer.from(padded, "base64").toString("utf8");
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const parsed = JSON.parse(decodeBase64Url(part)) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Sesión ya guardada por el login. Solo desarrollo: no llama a Auth.
 * Producción sigue usando `getUser()`.
 */
async function readDevAuthUserFromCookies(): Promise<CookieAuthUser | null> {
  const jar = await cookies();
  const parts = jar
    .getAll()
    .map((cookie) => {
      const match = cookie.name.match(AUTH_COOKIE_CHUNK);
      if (!match) return null;
      return {
        base: match[1],
        index: match[2] == null ? null : Number(match[2]),
        value: cookie.value,
      };
    })
    .filter((part): part is NonNullable<typeof part> => part != null);

  if (parts.length === 0) return null;

  const base = parts[0]?.base;
  const group = parts.filter((part) => part.base === base);
  const whole = group.find((part) => part.index == null);
  const raw = whole
    ? whole.value
    : group
        .filter((part) => part.index != null)
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
        .map((part) => part.value)
        .join("");

  if (!raw) return null;

  let decoded = raw;
  if (decoded.startsWith("base64-")) {
    try {
      decoded = decodeBase64Url(decoded.slice("base64-".length));
    } catch {
      return null;
    }
  }

  let session: Record<string, unknown>;
  try {
    const parsed = JSON.parse(decoded) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    session = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  const embedded = session.user;
  if (embedded && typeof embedded === "object") {
    const user = embedded as CookieAuthUser;
    if (typeof user.id === "string" && user.id) return user;
  }

  const accessToken = session.access_token;
  if (typeof accessToken !== "string") return null;
  const payload = decodeJwtPayload(accessToken);
  const id = payload?.sub;
  if (typeof id !== "string" || !id) return null;
  const metadata =
    payload.user_metadata && typeof payload.user_metadata === "object"
      ? (payload.user_metadata as Record<string, unknown>)
      : null;
  const appMetadata =
    payload.app_metadata && typeof payload.app_metadata === "object"
      ? (payload.app_metadata as Record<string, unknown>)
      : null;
  return {
    id,
    email: typeof payload.email === "string" ? payload.email : null,
    user_metadata: metadata,
    app_metadata: appMetadata,
  };
}

/**
 * Cuenta especial del personal (súper cuenta): si el usuario real es
 * STAFF y trae la cookie de «actuar por» válida para él, la sesión
 * efectiva pasa a ser la del cliente elegido (su id, su rol, sus
 * precios, su historial), con el empleado identificado en `actingAs`
 * para la auditoría. El destino solo puede ser CLIENT o BUSINESS:
 * jamás ADMIN ni otro miembro del personal. Sin cookie válida, la
 * sesión es la del propio empleado, marcada con `isStaff`.
 */
async function applyStaffActAs(
  realUser: SessionUser,
  appMetadata: Record<string, unknown> | null | undefined,
  skipActAs: boolean,
): Promise<SessionUser> {
  const isStaff = isStaffAppMetadata(appMetadata);
  if (!isStaff) {
    return { ...realUser, isStaff: false, actingAs: null };
  }
  if (skipActAs) {
    return { ...realUser, isStaff: true, actingAs: null };
  }

  let targetId: string | null = null;
  try {
    const jar = await cookies();
    targetId = parseActAsCookieValue(
      jar.get(STAFF_ACT_AS_COOKIE)?.value,
      realUser.id,
    );
  } catch {
    targetId = null;
  }
  if (!targetId) {
    return { ...realUser, isStaff: true, actingAs: null };
  }

  const admin = createSupabaseAdminClient();
  const [{ data: profile }, targetAuth] = await Promise.all([
    admin
      .from("profiles")
      .select("full_name, role, business_registration_status")
      .eq("id", targetId)
      .maybeSingle(),
    admin.auth.admin.getUserById(targetId),
  ]);
  const targetRole = normalizeRole(profile?.role ?? null);
  const targetUser = targetAuth?.data?.user ?? null;
  if (
    !profile ||
    !targetUser ||
    (targetRole !== "CLIENT" && targetRole !== "BUSINESS") ||
    // Nunca se actúa por la cuenta de otro miembro del personal.
    isStaffAppMetadata(targetUser.app_metadata)
  ) {
    return { ...realUser, isStaff: true, actingAs: null };
  }

  const brs = profile.business_registration_status;
  return {
    id: targetId,
    email: targetUser.email ?? "",
    role: targetRole,
    fullName:
      profile.full_name ??
      (typeof targetUser.user_metadata?.full_name === "string"
        ? targetUser.user_metadata.full_name
        : null),
    businessRegistrationStatus:
      brs === "pending" || brs === "approved" || brs === "rejected"
        ? brs
        : null,
    isStaff: true,
    actingAs: {
      staffId: realUser.id,
      staffEmail: realUser.email,
      staffName: realUser.fullName ?? null,
    },
  };
}

/**
 * @param options.throwOnNetworkError Distingue "sin sesión" de "sin conexión": con `true`
 * los fallos de red se propagan en lugar de devolver `null` (que los guards interpretarían
 * como falta de permisos). Los layouts públicos lo omiten para seguir renderizando offline.
 * @param options.skipActAs Devuelve al usuario REAL aunque sea personal
 * actuando por un cliente (guards de la consola del personal y login).
 */
export async function repoGetSessionUser(options?: {
  throwOnNetworkError?: boolean;
  skipActAs?: boolean;
}): Promise<SessionUser | null> {
  const throwOnNetworkError = options?.throwOnNetworkError ?? false;
  const skipActAs = options?.skipActAs ?? false;

  // ─── DESARROLLO ──────────────────────────────────────────────────────────────
  // En dev cada server action y API crea un createSupabaseServerClient() que,
  // al ejecutar cualquier query, llama auth.getSession() internamente y puede
  // disparar un refresh. Con decenas de llamadas concurrentes el proyecto de
  // Supabase (compartido con producción) devuelve 429 e invalida la sesión.
  //
  // Solución: leer el userId de la cookie (sin llamar a Auth) y usar el
  // cliente admin (service_role) para la query de perfiles, que no requiere JWT.
  if (process.env.NODE_ENV !== "production") {
    let cookieUser: CookieAuthUser | null = null;
    try {
      cookieUser = await readDevAuthUserFromCookies();
    } catch (e) {
      if (throwOnNetworkError) rethrowTaggingNetworkError(e);
      throw e;
    }
    if (!cookieUser) return null;

    const admin = createSupabaseAdminClient();
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("full_name, role, business_registration_status")
      .eq("id", cookieUser.id)
      .maybeSingle();

    if (profileError && throwOnNetworkError && isNetworkActionError(profileError)) {
      rethrowTaggingNetworkError(profileError);
    }

    const fromProfile = normalizeRole(profile?.role ?? null);
    const fromMeta = normalizeRole(
      typeof cookieUser.user_metadata?.role === "string"
        ? cookieUser.user_metadata.role
        : null,
    );
    const role: SessionUser["role"] = fromProfile ?? fromMeta ?? "CLIENT";
    const brs = profile?.business_registration_status;

    const realUser: SessionUser = {
      id: cookieUser.id,
      email: cookieUser.email ?? "",
      role,
      fullName:
        profile?.full_name ??
        (typeof cookieUser.user_metadata?.full_name === "string"
          ? cookieUser.user_metadata.full_name
          : null),
      businessRegistrationStatus:
        brs === "pending" || brs === "approved" || brs === "rejected"
          ? brs
          : null,
    };
    return applyStaffActAs(realUser, cookieUser.app_metadata, skipActAs);
  }

  // ─── PRODUCCIÓN ──────────────────────────────────────────────────────────────
  const supabase = await createSupabaseServerClient();

  // getUser() valida el JWT en el servidor; getSession() puede estar desfasado.
  let user: Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"] | null = null;
  let error: Error | null = null;
  try {
    const result = await supabase.auth.getUser();
    user = result.data.user;
    error = result.error;
  } catch (e) {
    if (isRefreshTokenNotFoundError(e)) {
      return null;
    }
    if (throwOnNetworkError) rethrowTaggingNetworkError(e);
    throw e;
  }

  if (error) {
    if (throwOnNetworkError && isNetworkActionError(error)) {
      rethrowTaggingNetworkError(error);
    }
    return null;
  }
  if (!user) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("full_name, role, business_registration_status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError && throwOnNetworkError && isNetworkActionError(profileError)) {
    rethrowTaggingNetworkError(profileError);
  }

  const fromProfile = normalizeRole(profile?.role ?? null);
  const fromMeta = normalizeRole(
    typeof user.user_metadata?.role === "string"
      ? user.user_metadata.role
      : null
  );
  const role: SessionUser["role"] =
    fromProfile ?? fromMeta ?? "CLIENT";

  const brs = profile?.business_registration_status;
  const businessRegistrationStatus =
    brs === "pending" || brs === "approved" || brs === "rejected"
      ? brs
      : null;

  const realUser: SessionUser = {
    id: user.id,
    email: user.email ?? "",
    role,
    fullName:
      profile?.full_name ??
      (typeof user.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : null),
    businessRegistrationStatus,
  };
  return applyStaffActAs(realUser, user.app_metadata, skipActAs);
}

export async function repoGetBusinessLoginBlockReason(
  email: string
): Promise<"pending" | "rejected" | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("business_login_block_reason", {
    check_email: email.trim().toLowerCase(),
  });
  if (error) {
    console.error("business_login_block_reason:", error.message);
    return null;
  }
  if (data === "pending" || data === "rejected") return data;
  return null;
}

export async function repoLogout() {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

