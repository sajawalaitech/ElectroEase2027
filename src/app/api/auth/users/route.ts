import { NextResponse } from "next/server";
import { z } from "zod";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";

const updateRoleSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(["admin", "staff"]).optional(),
  is_active: z.boolean().optional(),
  full_name: z.string().trim().min(1).max(120).optional(),
});

export async function GET() {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.ctx.supabase
    .from("na_users")
    .select("id, auth_user_id, email, full_name, role, is_active, created_at")
    .order("created_at", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ users: data ?? [] });
}

export async function PATCH(req: Request) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const parsed = updateRoleSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid user update payload." }, { status: 400 });
  }

  const { id, ...updates } = parsed.data;
  const { data, error } = await auth.ctx.supabase
    .from("na_users")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await auth.ctx.supabase.from("na_audit_logs").insert({
    entity_type: "na_user",
    entity_id: id,
    action: "user_updated",
    actor_user_id: auth.ctx.profile.id,
    actor_email: auth.ctx.profile.email,
    after_state: updates,
  });
  return NextResponse.json({ user: data });
}
