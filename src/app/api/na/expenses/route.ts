import { NextResponse } from "next/server";
import { z } from "zod";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";
import { expenseSchema } from "@/lib/na/schemas";

export async function GET(req: Request) {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const yearParam = url.searchParams.get("year");
  const monthParam = url.searchParams.get("month");

  const { supabase } = auth.ctx;
  const [catsRes, expRes] = await Promise.all([
    supabase
      .from("expense_categories")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    (() => {
      let q = supabase
        .from("expenses")
        .select("*")
        .order("year", { ascending: true })
        .order("month", { ascending: true });
      if (yearParam && Number(yearParam) > 0) q = q.eq("year", Number(yearParam));
      if (monthParam && Number(monthParam) > 0) q = q.eq("month", Number(monthParam));
      return q;
    })(),
  ]);

  if (expRes.error) return NextResponse.json({ error: expRes.error.message }, { status: 500 });
  if (catsRes.error) return NextResponse.json({ error: catsRes.error.message }, { status: 500 });

  return NextResponse.json({
    categories: catsRes.data ?? [],
    expenses: expRes.data ?? [],
  });
}

export async function POST(req: Request) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const rawBody = await req.json().catch(() => null);
  const parsed = expenseSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { data, error } = await auth.ctx.supabase
    .from("expenses")
    .insert({ ...parsed.data, created_by: auth.ctx.profile.id })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await auth.ctx.supabase.from("na_audit_logs").insert({
    entity_type: "expense",
    entity_id: data.id,
    action: "expense_created",
    actor_user_id: auth.ctx.profile.id,
    actor_email: auth.ctx.profile.email,
    after_state: parsed.data,
  });

  return NextResponse.json({ expense: data }, { status: 201 });
}

const patchExpenseSchema = z.object({
  id: z.string().uuid(),
  amount: z.coerce.number().min(0).optional(),
  remarks: z.string().trim().max(400).optional(),
  category_id: z.string().uuid().optional(),
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const parsed = patchExpenseSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload." }, { status: 400 });
  }

  const { id, ...updates } = parsed.data;
  const { data, error } = await auth.ctx.supabase
    .from("expenses")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await auth.ctx.supabase.from("na_audit_logs").insert({
    entity_type: "expense",
    entity_id: id,
    action: "expense_updated",
    actor_user_id: auth.ctx.profile.id,
    actor_email: auth.ctx.profile.email,
    after_state: updates,
  });
  return NextResponse.json({ expense: data });
}

export async function DELETE(req: Request) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Expense ID is required." }, { status: 400 });

  const { data: before } = await auth.ctx.supabase
    .from("expenses")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  const { error } = await auth.ctx.supabase.from("expenses").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await auth.ctx.supabase.from("na_audit_logs").insert({
    entity_type: "expense",
    entity_id: id,
    action: "expense_deleted",
    actor_user_id: auth.ctx.profile.id,
    actor_email: auth.ctx.profile.email,
    before_state: before,
  });
  return NextResponse.json({ success: true });
}
