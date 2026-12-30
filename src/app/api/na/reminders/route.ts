import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";
import { reminderLogSchema } from "@/lib/na/schemas";

export async function GET() {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;
  const { supabase } = auth.ctx;

  const [candidatesRes, settingsRes, logsRes] = await Promise.all([
    supabase
      .from("v_customer_ledger_summary")
      .select(
        "customer_id, sale_id, serial_number, customer_code, full_name, contact_raw, primary_phone, product_name, status, installments_paid, amount_recovered, remaining_amount, overdue_amount, monthly_installment, due_day"
      )
      .in("status", ["OVERDUE", "ON TRACK"])
      .gte("remaining_amount", 1)
      .order("overdue_amount", { ascending: false })
      .order("serial_number", { ascending: true }),
    supabase.from("business_settings").select("*").eq("id", 1).maybeSingle(),
    supabase
      .from("reminders")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (candidatesRes.error) {
    return NextResponse.json({ error: candidatesRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    reminders: candidatesRes.data ?? [],
    settings: settingsRes.data ?? null,
    recentLogs: logsRes.data ?? [],
  });
}

/**
 * Records that an administrator opened/prepared a WhatsApp reminder.
 * NEVER modifies payment status, balances, or installments received.
 */
export async function POST(req: Request) {
  const auth = await requireNaApiAuth(["admin", "staff"]);
  if (!auth.ok) return auth.response;

  const rawBody = await req.json().catch(() => null);
  const parsed = reminderLogSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid reminder log payload.", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const r = parsed.data;
  const { data, error } = await auth.ctx.supabase
    .from("reminders")
    .insert({
      ...r,
      sent_by: auth.ctx.profile.id,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await auth.ctx.supabase.from("na_audit_logs").insert({
    entity_type: "reminder",
    entity_id: data.id,
    action: "whatsapp_reminder_opened",
    actor_user_id: auth.ctx.profile.id,
    actor_email: auth.ctx.profile.email,
    after_state: {
      customer_id: r.customer_id,
      phone: r.recipient_phone,
      status_snapshot: r.status_snapshot,
    },
  });

  return NextResponse.json({ log: data }, { status: 201 });
}
