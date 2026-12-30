import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";
import { createCustomerSaleSchema } from "@/lib/na/schemas";
import { normalizePakistanPhone } from "@/lib/na/calculations";

export async function GET(req: Request) {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const search = (url.searchParams.get("q") || "").trim();
  const status = (url.searchParams.get("status") || "").trim().toUpperCase();
  const sort = url.searchParams.get("sort") || "serial_desc";
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get("limit") || 50)));
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  let query = auth.ctx.supabase
    .from("v_customer_ledger_summary")
    .select("*", { count: "exact" });

  if (status && status !== "ALL") {
    query = query.eq("status", status);
  }

  if (search) {
    const escaped = search.replace(/[%,()]/g, " ");
    query = query.or(
      `customer_code.ilike.%${escaped}%,full_name.ilike.%${escaped}%,contact_raw.ilike.%${escaped}%,primary_phone.ilike.%${escaped}%,product_name.ilike.%${escaped}%`
    );
  }

  switch (sort) {
    case "overdue_desc":
      query = query.order("overdue_amount", { ascending: false });
      break;
    case "overdue_asc":
      query = query.order("overdue_amount", { ascending: true });
      break;
    case "remaining_desc":
      query = query.order("remaining_amount", { ascending: false });
      break;
    case "serial_asc":
      query = query.order("serial_number", { ascending: true });
      break;
    case "name_asc":
      query = query.order("full_name", { ascending: true });
      break;
    default:
      query = query.order("serial_number", { ascending: false });
      break;
  }

  const { data, error, count } = await query.range(from, to);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    customers: data ?? [],
    total: count ?? 0,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / limit)),
  });
}

export async function POST(req: Request) {
  const auth = await requireNaApiAuth(["admin", "staff"]);
  if (!auth.ok) return auth.response;

  const rawBody = await req.json().catch(() => null);
  const parsed = createCustomerSaleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed.",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const primaryPhone = normalizePakistanPhone(input.contact_raw);

  const { data, error } = await auth.ctx.supabase.rpc("create_na_customer_sale", {
    p_payload: {
      ...input,
      primary_phone: primaryPhone,
    },
    p_actor_user_id: auth.ctx.profile.id,
    p_actor_email: auth.ctx.profile.email,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ result: data }, { status: 201 });
}
