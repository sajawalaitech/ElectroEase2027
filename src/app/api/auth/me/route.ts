import { NextResponse } from "next/server";
import { createSupabaseAuthServerClient } from "@/lib/supabase/auth-server";

export async function GET() {
  try {
    const supabase = await createSupabaseAuthServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ authenticated: false, user: null, profile: null });
    }

    const { data: profile } = await supabase
      .from("na_users")
      .select("id, auth_user_id, email, full_name, role, is_active, created_at")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    return NextResponse.json({
      authenticated: true,
      user: { id: user.id, email: user.email },
      profile: profile ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Auth check failed" },
      { status: 500 }
    );
  }
}
