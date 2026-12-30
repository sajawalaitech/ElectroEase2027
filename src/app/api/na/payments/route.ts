import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";
import { recordPaymentSchema } from "@/lib/na/schemas";

export async function GET(req: Request) {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const saleId = url.searchParams.get("sale_id");
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));

  let q = auth.ctx.supabase
    .from("payments")
    .select("*, na_customers(customer_code, full_name, serial_number)")
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (saleId) q = q.eq("sale_id", saleId);
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ payments: data ?? [] });
}

export async function POST(req: Request) {
  const auth = await requireNaApiAuth(["admin", "staff"]);
  if (!auth.ok) return auth.response;

  const rawBody = await req.json().catch(() => null);
  const parsed = recordPaymentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const p = parsed.data;
  const { data, error } = await auth.ctx.supabase.rpc("record_na_payment", {
    p_sale_id: p.sale_id,
    p_amount: p.amount,
    p_payment_date: p.payment_date,
    p_payment_type: p.payment_type,
    p_payment_method: p.payment_method,
    p_payment_reference: p.payment_reference || null,
    p_installment_number: p.installment_number ?? null,
    p_remarks: p.remarks || null,
    p_actor_user_id: auth.ctx.profile.id,
    p_actor_email: auth.ctx.profile.email,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ payment: data }, { status: 201 });
}
