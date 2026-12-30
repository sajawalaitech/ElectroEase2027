import { NextResponse } from "next/server";
import { z } from "zod";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";

const settingsSchema = z.object({
  business_name: z.string().trim().min(1).max(120).optional(),
  id_prefix: z.string().trim().min(1).max(10).optional(),
  whatsapp_sender_name: z.string().trim().min(1).max(80).optional(),
  whatsapp_phone: z.string().trim().max(30).optional(),
  reminder_template: z.string().trim().min(10).max(1000).optional(),
  address: z.string().trim().max(250).optional(),
  phone: z.string().trim().max(40).optional(),
  default_due_day: z.coerce.number().int().min(1).max(31).optional(),
  low_stock_threshold: z.coerce.number().int().min(0).max(100).optional(),
});

export async function GET() {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;

  const { supabase, role } = auth.ctx;
  const [settingsRes, auditsRes] = await Promise.all([
    supabase.from("business_settings").select("*").eq("id", 1).maybeSingle(),
    role === "admin"
      ? supabase
          .from("na_audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [] }),
  ]);

  return NextResponse.json({
    settings: settingsRes.data ?? null,
    auditLogs: auditsRes.data ?? [],
  });
}

export async function PATCH(req: Request) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const parsed = settingsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings payload." }, { status: 400 });
  }

  const { data, error } = await auth.ctx.supabase
    .from("business_settings")
    .update(parsed.data)
    .eq("id", 1)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await auth.ctx.supabase.from("na_audit_logs").insert({
    entity_type: "business_settings",
    entity_id: "1",
    action: "settings_updated",
    actor_user_id: auth.ctx.profile.id,
    actor_email: auth.ctx.profile.email,
    after_state: parsed.data,
  });

  return NextResponse.json({ settings: data });
}
