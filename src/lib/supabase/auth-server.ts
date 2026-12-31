import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { NaUserProfile, NaUserRole } from "@/lib/na/types";

export async function createSupabaseAuthServerClient(): Promise<SupabaseClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("Supabase URL and anon key must be configured in .env.local.");
  }
  const cookieStore = await cookies();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options?: Record<string, unknown> }>) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options as Parameters<typeof cookieStore.set>[2]);
          });
        } catch {
          // Called from a Server Component where mutating cookies isn't supported.
        }
      },
    },
  });
}

export interface NaSessionContext {
  supabase: SupabaseClient;
  user: User;
  profile: NaUserProfile;
  role: NaUserRole;
}

/**
 * Verifies authenticated Supabase session + active na_users role (never trusts user_metadata!).
 * Returns either a valid context or an HTTP 401/403 NextResponse.
 */
export async function requireNaApiAuth(
  allowedRoles?: NaUserRole[]
): Promise<{ ok: true; ctx: NaSessionContext } | { ok: false; response: NextResponse }> {
  try {
    const supabase = await createSupabaseAuthServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Authentication required. Please sign in.", code: "UNAUTHORIZED" },
          { status: 401 }
        ),
      };
    }

    const { data: profile, error: profError } = await supabase
      .from("na_users")
      .select("id, auth_user_id, email, full_name, role, is_active, created_at")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    if (profError) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: profError.message, code: "PROFILE_ERROR" },
          { status: 500 }
        ),
      };
    }

    if (!profile || !profile.is_active) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: "Your account is not authorized for NA Electronics ERP. Contact your administrator.",
            code: "FORBIDDEN",
          },
          { status: 403 }
        ),
      };
    }

    const typedProfile = profile as NaUserProfile;
    if (allowedRoles && !allowedRoles.includes(typedProfile.role)) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: `This action requires ${allowedRoles.join(" or ")} permissions.`,
            code: "INSUFFICIENT_ROLE",
          },
          { status: 403 }
        ),
      };
    }

    return {
      ok: true,
      ctx: {
        supabase,
        user,
        profile: typedProfile,
        role: typedProfile.role,
      },
    };
  } catch (err) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: err instanceof Error ? err.message : "Authentication error",
          code: "AUTH_ERROR",
        },
        { status: 500 }
      ),
    };
  }
}

export async function getNaServerSession(): Promise<NaSessionContext | null> {
  try {
    const supabase = await createSupabaseAuthServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    const { data: profile } = await supabase
      .from("na_users")
      .select("id, auth_user_id, email, full_name, role, is_active, created_at")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    if (!profile || !profile.is_active) return null;
    const typedProfile = profile as NaUserProfile;
    return {
      supabase,
      user,
      profile: typedProfile,
      role: typedProfile.role,
    };
  } catch {
    return null;
  }
}
