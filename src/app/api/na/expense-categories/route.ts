import { NextResponse } from "next/server";
import { z } from "zod";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";

const catCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

const catRenameSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
});

export async function GET() {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.ctx.supabase
    .from("expense_categories")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ categories: data ?? [] });
}

export async function POST(req: Request) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const parsed = catCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Category name required." }, { status: 400 });

  const { data: maxRow } = await auth.ctx.supabase
    .from("expense_categories")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await auth.ctx.supabase
    .from("expense_categories")
    .insert({ name: parsed.data.name, sort_order: (maxRow?.sort_order ?? 11) + 1 })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ category: data }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const parsed = catRenameSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid rename payload." }, { status: 400 });

  const { data, error } = await auth.ctx.supabase
    .from("expense_categories")
    .update({ name: parsed.data.name })
    .eq("id", parsed.data.id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ category: data });
}
