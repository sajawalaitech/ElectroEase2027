import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";
import { updateCustomerSaleSchema } from "@/lib/na/schemas";
import { normalizePakistanPhone } from "@/lib/na/calculations";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  const { supabase } = auth.ctx;

  // Allow lookup by customer_id UUID OR customer_code
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

  let q = supabase.from("v_customer_ledger_summary").select("*");
  q = isUuid ? q.eq("customer_id", id) : q.eq("customer_code", id);
  const { data: ledger, error } = await q.maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!ledger) {
    return NextResponse.json({ error: "Customer record not found." }, { status: 404 });
  }

  const [paymentsRes, schedulesRes, remindersRes] = await Promise.all([
    supabase
      .from("payments")
      .select("*")
      .eq("sale_id", ledger.sale_id)
      .order("payment_date", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("na_installment_schedules")
      .select("*")
      .eq("sale_id", ledger.sale_id)
      .order("installment_number", { ascending: true }),
    supabase
      .from("reminders")
      .select("*")
      .eq("sale_id", ledger.sale_id)
      .order("created_at", { ascending: false }),
  ]);

  return NextResponse.json({
    customer: ledger,
    payments: paymentsRes.data ?? [],
    schedules: schedulesRes.data ?? [],
    reminders: remindersRes.data ?? [],
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNaApiAuth(["admin", "staff"]);
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  const rawBody = await req.json().catch(() => null);
  const parsed = updateCustomerSaleSchema.safeParse({ ...rawBody, customer_id: id });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload.", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const { supabase, profile } = auth.ctx;

  // Update customer info
  const custUpdates: Record<string, unknown> = {};
  if (d.full_name !== undefined) custUpdates.full_name = d.full_name;
  if (d.contact_raw !== undefined) {
    custUpdates.contact_raw = d.contact_raw || null;
    custUpdates.primary_phone = normalizePakistanPhone(d.contact_raw);
  }
  if (d.issued_by !== undefined) custUpdates.issued_by = d.issued_by || null;
  if (d.remarks !== undefined) custUpdates.remarks = d.remarks || null;

  if (Object.keys(custUpdates).length > 0) {
    const { error } = await supabase
      .from("na_customers")
      .update(custUpdates)
      .eq("id", d.customer_id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Upsert Guarantors
  if (d.guarantor_1 !== undefined) {
    if (d.guarantor_1.trim()) {
      await supabase.from("customer_guarantors").upsert(
        {
          customer_id: d.customer_id,
          guarantor_order: 1,
          name: d.guarantor_1.trim(),
          raw_text: d.guarantor_1.trim(),
        },
        { onConflict: "customer_id,guarantor_order" }
      );
    } else {
      await supabase
        .from("customer_guarantors")
        .delete()
        .eq("customer_id", d.customer_id)
        .eq("guarantor_order", 1);
    }
  }
  if (d.guarantor_2 !== undefined) {
    if (d.guarantor_2.trim()) {
      await supabase.from("customer_guarantors").upsert(
        {
          customer_id: d.customer_id,
          guarantor_order: 2,
          name: d.guarantor_2.trim(),
          raw_text: d.guarantor_2.trim(),
        },
        { onConflict: "customer_id,guarantor_order" }
      );
    } else {
      await supabase
        .from("customer_guarantors")
        .delete()
        .eq("customer_id", d.customer_id)
        .eq("guarantor_order", 2);
    }
  }

  // Update sale fields
  const saleUpdates: Record<string, unknown> = {};
  for (const key of [
    "imei_last_4",
    "delivery_status",
    "product_name",
    "purchase_date",
    "market_price",
    "selling_price",
    "our_price",
    "discount",
    "fine",
    "issued_by",
    "cheque_taken",
    "box_taken",
    "remarks",
  ] as const) {
    if (d[key] !== undefined) saleUpdates[key] = d[key];
  }

  if (Object.keys(saleUpdates).length > 0) {
    const { error } = await supabase
      .from("sales")
      .update(saleUpdates)
      .eq("id", d.sale_id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Update plan fields
  const planUpdates: Record<string, unknown> = {};
  for (const key of [
    "due_day",
    "starting_month",
    "number_of_installments",
    "monthly_installment",
    "monthly_installment_spec",
    "down_payment",
  ] as const) {
    if (d[key] !== undefined) planUpdates[key] = d[key];
  }
  if (Object.keys(planUpdates).length > 0) {
    const { error } = await supabase
      .from("installment_plans")
      .update(planUpdates)
      .eq("sale_id", d.sale_id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await supabase.from("na_audit_logs").insert({
    entity_type: "customer_sale",
    entity_id: d.sale_id,
    action: "customer_sale_updated",
    actor_user_id: profile.id,
    actor_email: profile.email,
    after_state: { custUpdates, saleUpdates, planUpdates },
  });

  return NextResponse.json({ success: true });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  const { supabase, profile } = auth.ctx;

  const { data: before } = await supabase
    .from("na_customers")
    .select("id, customer_code, full_name, serial_number")
    .eq("id", id)
    .maybeSingle();

  if (!before) {
    return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  }

  const now = new Date().toISOString();
  const { error: custErr } = await supabase
    .from("na_customers")
    .update({ is_deleted: true, deleted_at: now, deleted_by: profile.id })
    .eq("id", id);

  if (custErr) return NextResponse.json({ error: custErr.message }, { status: 400 });

  await supabase
    .from("sales")
    .update({ is_deleted: true })
    .eq("customer_id", id);

  await supabase.from("na_audit_logs").insert({
    entity_type: "customer",
    entity_id: id,
    action: "customer_soft_deleted",
    actor_user_id: profile.id,
    actor_email: profile.email,
    before_state: before,
  });

  return NextResponse.json({ success: true, deletedId: id });
}
