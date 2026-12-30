import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";

export async function GET() {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;
  const { supabase } = auth.ctx;

  const [ledgerRes, invRes, expRes, payRes, stmtRes] = await Promise.all([
    supabase
      .from("v_customer_ledger_summary")
      .select(
        "customer_id, serial_number, customer_code, full_name, primary_phone, contact_raw, product_name, due_day, monthly_installment, overdue_amount, remaining_amount, amount_recovered, gross_profit, guarantor_1, status, purchase_date"
      ),
    supabase
      .from("inventory")
      .select("quantity, price, amount, availability")
      .eq("is_deleted", false),
    supabase.from("expenses").select("amount, year"),
    supabase
      .from("payments")
      .select("amount, payment_type, is_reversed"),
    supabase.from("v_yearly_financial_statement").select("*").order("year"),
  ]);

  if (ledgerRes.error) {
    return NextResponse.json({ error: ledgerRes.error.message }, { status: 500 });
  }

  const rows = ledgerRes.data ?? [];
  const invRows = invRes.data ?? [];
  const expRows = expRes.data ?? [];
  const payRows = payRes.data ?? [];

  let overdueCount = 0;
  let onTrackCount = 0;
  let completedCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let checkDataCount = 0;
  let totalOutstanding = 0;
  let totalOverdueAmount = 0;
  let totalGrossProfit = 0;

  for (const r of rows) {
    const rem = Number(r.remaining_amount ?? 0);
    const ov = Number(r.overdue_amount ?? 0);
    const gp = Number(r.gross_profit ?? 0);
    totalOutstanding += rem;
    totalOverdueAmount += ov;
    totalGrossProfit += gp;
    switch (r.status) {
      case "OVERDUE":
        overdueCount += 1;
        break;
      case "ON TRACK":
        onTrackCount += 1;
        break;
      case "PAID":
        completedCount += 1;
        break;
      case "PENDING":
        pendingCount += 1;
        break;
      case "CANCELLED":
        cancelledCount += 1;
        break;
      case "CHECK DATA":
        checkDataCount += 1;
        break;
    }
  }

  let itemsInStock = 0;
  let totalStockValue = 0;
  let lowStockProducts = 0;
  let outOfStockProducts = 0;
  for (const i of invRows) {
    itemsInStock += Number(i.quantity ?? 0);
    totalStockValue += Number(i.amount ?? 0);
    if (i.availability === "Low Stock") lowStockProducts += 1;
    if (i.availability === "Out of Stock") outOfStockProducts += 1;
  }

  const totalBusinessExpenses = expRows.reduce(
    (sum, e) => sum + Number(e.amount ?? 0),
    0
  );

  const totalInstallmentCollections = payRows.reduce((sum, p) => {
    const amt = Number(p.amount ?? 0);
    if (p.payment_type === "reversal") return sum - amt;
    return sum + amt;
  }, 0);

  const netProfit = totalGrossProfit - totalBusinessExpenses;

  const overdueCustomers = rows
    .filter((r) => r.status === "OVERDUE")
    .sort((a, b) => Number(b.overdue_amount) - Number(a.overdue_amount));

  return NextResponse.json({
    kpis: {
      totalCustomers: rows.length,
      overdueCustomers: overdueCount,
      onTrackCustomers: onTrackCount,
      completedCustomers: completedCount,
      pendingCustomers: pendingCount,
      cancelledCustomers: cancelledCount,
      checkDataCustomers: checkDataCount,
      totalOutstanding: Math.round(totalOutstanding * 100) / 100,
      totalOverdueAmount: Math.round(totalOverdueAmount * 100) / 100,
      itemsInStock,
      totalProducts: invRows.length,
      lowStockProducts,
      outOfStockProducts,
      totalStockValue: Math.round(totalStockValue * 100) / 100,
      totalInstallmentCollections:
        Math.round(totalInstallmentCollections * 100) / 100,
      totalGrossProfit: Math.round(totalGrossProfit * 100) / 100,
      totalBusinessExpenses: Math.round(totalBusinessExpenses * 100) / 100,
      netProfit: Math.round(netProfit * 100) / 100,
    },
    overdueList: overdueCustomers,
    yearlyStatement: stmtRes.data ?? [],
  });
}
