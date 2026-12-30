import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";

export async function GET() {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.ctx.supabase
    .from("v_yearly_financial_statement")
    .select("*")
    .order("year", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = data ?? [];
  const totals = rows.reduce(
    (acc, r) => ({
      outstanding: acc.outstanding + Number(r.outstanding ?? 0),
      gross_profit: acc.gross_profit + Number(r.gross_profit ?? 0),
      expenses: acc.expenses + Number(r.expenses ?? 0),
      net_profit: acc.net_profit + Number(r.net_profit ?? 0),
      customer_count: acc.customer_count + Number(r.customer_count ?? 0),
    }),
    { outstanding: 0, gross_profit: 0, expenses: 0, net_profit: 0, customer_count: 0 }
  );

  return NextResponse.json({ rows, totals });
}
