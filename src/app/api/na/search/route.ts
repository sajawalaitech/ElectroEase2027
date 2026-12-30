import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";

export async function GET(req: Request) {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const code = (url.searchParams.get("code") || "").trim();
  const suggest = url.searchParams.get("suggest") === "1";

  const { supabase } = auth.ctx;

  if (suggest) {
    const escaped = code.replace(/[%,()]/g, " ");
    let q = supabase
      .from("v_customer_ledger_summary")
      .select("customer_id, customer_code, full_name, primary_phone, status")
      .order("serial_number", { ascending: false })
      .limit(20);
    if (escaped) {
      q = q.or(
        `customer_code.ilike.%${escaped}%,legacy_customer_code.ilike.%${escaped}%,full_name.ilike.%${escaped}%,contact_raw.ilike.%${escaped}%`
      );
    }
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ suggestions: data ?? [] });
  }

  if (!code) {
    return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
  }

  // Exact match on customer_code or legacy_customer_code
  const { data: exact, error } = await supabase
    .from("v_customer_ledger_summary")
    .select("*")
    .or(`customer_code.ilike.${code},legacy_customer_code.ilike.${code}`)
    .limit(1)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!exact) {
    return NextResponse.json(
      { error: `No customer found with ID "${code}".` },
      { status: 404 }
    );
  }

  const [paymentsRes, schedulesRes] = await Promise.all([
    supabase
      .from("payments")
      .select("*")
      .eq("sale_id", exact.sale_id)
      .order("payment_date", { ascending: true })
      .order("installment_number", { ascending: true }),
    supabase
      .from("na_installment_schedules")
      .select("*")
      .eq("sale_id", exact.sale_id)
      .order("installment_number", { ascending: true }),
  ]);

  return NextResponse.json({
    customer: exact,
    payments: paymentsRes.data ?? [],
    schedules: schedulesRes.data ?? [],
  });
}
