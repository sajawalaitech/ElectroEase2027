import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const reason = typeof body?.reason === "string" ? body.reason : "Admin reversal";

  const { data, error } = await auth.ctx.supabase.rpc("reverse_na_payment", {
    p_payment_id: id,
    p_reason: reason,
    p_actor_user_id: auth.ctx.profile.id,
    p_actor_email: auth.ctx.profile.email,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ reversal: data });
}
