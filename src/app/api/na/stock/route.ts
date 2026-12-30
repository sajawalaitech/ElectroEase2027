import { NextResponse } from "next/server";
import { z } from "zod";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";
import { inventorySchema } from "@/lib/na/schemas";

export async function GET(req: Request) {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();

  const { data, error } = await auth.ctx.supabase
    .from("inventory")
    .select("*")
    .eq("is_deleted", false)
    .order("serial_number", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const all = data ?? [];
  const filtered = q
    ? all.filter(
        (i) =>
          i.brand?.toLowerCase().includes(q) ||
          i.model?.toLowerCase().includes(q) ||
          i.ram?.toLowerCase().includes(q) ||
          i.storage?.toLowerCase().includes(q) ||
          i.availability?.toLowerCase().includes(q)
      )
    : all;

  const summary = {
    totalUnits: all.reduce((s, i) => s + Number(i.quantity ?? 0), 0),
    stockValue: all.reduce((s, i) => s + Number(i.amount ?? 0), 0),
    totalProducts: all.length,
    lowStock: all.filter((i) => i.availability === "Low Stock").length,
    outOfStock: all.filter((i) => i.availability === "Out of Stock").length,
  };

  return NextResponse.json({ items: filtered, summary });
}

export async function POST(req: Request) {
  const auth = await requireNaApiAuth(["admin", "staff"]);
  if (!auth.ok) return auth.response;

  const parsed = inventorySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { supabase, profile } = auth.ctx;
  const { data: maxRow } = await supabase
    .from("inventory")
    .select("serial_number")
    .order("serial_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextSerial = (maxRow?.serial_number ?? 0) + 1;
  const { data, error } = await supabase
    .from("inventory")
    .insert({ ...parsed.data, serial_number: nextSerial })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  if (parsed.data.quantity > 0) {
    await supabase.from("na_inventory_transactions").insert({
      inventory_id: data.id,
      transaction_type: "opening_stock",
      quantity_change: parsed.data.quantity,
      quantity_before: 0,
      quantity_after: parsed.data.quantity,
      notes: "Initial stock entry",
      created_by: profile.id,
    });
  }

  await supabase.from("na_audit_logs").insert({
    entity_type: "inventory",
    entity_id: data.id,
    action: "inventory_created",
    actor_user_id: profile.id,
    actor_email: profile.email,
    after_state: data,
  });

  return NextResponse.json({ item: data }, { status: 201 });
}

const patchStockSchema = z.object({
  id: z.string().uuid(),
  brand: z.string().trim().min(1).max(80).optional(),
  model: z.string().trim().min(1).max(120).optional(),
  ram: z.string().trim().max(30).optional(),
  storage: z.string().trim().max(30).optional(),
  price: z.coerce.number().min(0).optional(),
  quantity: z.coerce.number().int().min(0).optional(),
  remarks: z.string().trim().max(300).optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireNaApiAuth(["admin", "staff"]);
  if (!auth.ok) return auth.response;

  const parsed = patchStockSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid stock update payload." }, { status: 400 });
  }

  const { id, quantity, ...metaUpdates } = parsed.data;
  const { supabase, profile } = auth.ctx;

  if (quantity !== undefined) {
    const { data: current } = await supabase
      .from("inventory")
      .select("quantity")
      .eq("id", id)
      .single();
    if (!current) return NextResponse.json({ error: "Item not found." }, { status: 404 });
    const delta = quantity - Number(current.quantity);
    if (delta !== 0) {
      const { error: adjErr } = await supabase.rpc("adjust_inventory_stock", {
        p_inventory_id: id,
        p_quantity_change: delta,
        p_transaction_type: delta > 0 ? "purchase_in" : "adjustment",
        p_notes: "Manual inventory adjustment",
        p_actor_user_id: profile.id,
        p_actor_email: profile.email,
      });
      if (adjErr) return NextResponse.json({ error: adjErr.message }, { status: 400 });
    }
  }

  if (Object.keys(metaUpdates).length > 0) {
    const { error } = await supabase
      .from("inventory")
      .update(metaUpdates)
      .eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const { data: updated } = await supabase
    .from("inventory")
    .select("*")
    .eq("id", id)
    .single();
  return NextResponse.json({ item: updated });
}

export async function DELETE(req: Request) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Item ID required." }, { status: 400 });

  const { error } = await auth.ctx.supabase
    .from("inventory")
    .update({ is_deleted: true })
    .eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await auth.ctx.supabase.from("na_audit_logs").insert({
    entity_type: "inventory",
    entity_id: id,
    action: "inventory_deleted",
    actor_user_id: auth.ctx.profile.id,
    actor_email: auth.ctx.profile.email,
  });
  return NextResponse.json({ success: true });
}
