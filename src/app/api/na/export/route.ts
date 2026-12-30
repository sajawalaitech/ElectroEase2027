import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";
import { buildExcelBuffer, buildTablePdfBytes } from "@/lib/na/exports";
import { MONTH_NAMES, formatOrdinal, formatPKR } from "@/lib/na/calculations";

export async function GET(req: Request) {
  const auth = await requireNaApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const type = url.searchParams.get("type") || "customers";
  const format = (url.searchParams.get("format") || "xlsx").toLowerCase();
  const year = Number(url.searchParams.get("year") || 0);
  const { supabase } = auth.ctx;

  const sendFile = (data: Buffer | Uint8Array, filename: string, mime: string) =>
    new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": mime,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });

  if (type === "overdue" || type === "customers" || type === "completed") {
    let q = supabase.from("v_customer_ledger_summary").select("*");
    if (type === "overdue") q = q.eq("status", "OVERDUE").order("overdue_amount", { ascending: false });
    else if (type === "completed") q = q.eq("status", "PAID").order("serial_number", { ascending: true });
    else q = q.order("serial_number", { ascending: true });

    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rows = (data ?? []).map((r) => ({
      sno: r.serial_number,
      code: r.customer_code,
      name: r.full_name,
      contact: r.contact_raw || "",
      item: r.product_name,
      purchase_date: r.purchase_date || "",
      due_day: formatOrdinal(r.due_day),
      inst_count: r.number_of_installments ?? 0,
      monthly: Number(r.monthly_installment ?? 0),
      total: Number(r.final_selling_amount ?? 0),
      dp: Number(r.down_payment ?? 0),
      recovered: Number(r.amount_recovered ?? 0),
      overdue: Number(r.overdue_amount ?? 0),
      remaining: Number(r.remaining_amount ?? 0),
      status: r.status,
      guarantor: r.guarantor_1 || r.guarantor_2 || "",
    }));

    const title =
      type === "overdue"
        ? "Overdue Customers Report"
        : type === "completed"
          ? "Completed Installments Report"
          : "Customers Master Report";

    if (format === "pdf") {
      const pdfBytes = await buildTablePdfBytes({
        title,
        landscape: true,
        columns: [
          { key: "sno", label: "S.No", width: 38 },
          { key: "code", label: "Customer ID", width: 88 },
          { key: "name", label: "Customer Name", width: 112 },
          { key: "contact", label: "Contact", width: 82 },
          { key: "item", label: "Item", width: 115 },
          { key: "due_day", label: "Due", width: 38 },
          { key: "total", label: "Total", width: 58, align: "right" },
          { key: "recovered", label: "Received", width: 58, align: "right" },
          { key: "overdue", label: "Overdue", width: 58, align: "right" },
          { key: "remaining", label: "Remaining", width: 60, align: "right" },
          { key: "status", label: "Status", width: 60 },
        ],
        rows,
        summaryLine: `Total Customers: ${rows.length} | Total Received: ${formatPKR(rows.reduce((s, r) => s + r.recovered, 0))} | Total Overdue: ${formatPKR(rows.reduce((s, r) => s + r.overdue, 0))} | Total Remaining: ${formatPKR(rows.reduce((s, r) => s + r.remaining, 0))}`,
      });
      return sendFile(pdfBytes, `na-${type}-report.pdf`, "application/pdf");
    }

    const buf = buildExcelBuffer(
      title,
      [
        { key: "sno", label: "S.No", width: 8 },
        { key: "code", label: "Customer ID", width: 20 },
        { key: "name", label: "Customer Name", width: 24 },
        { key: "contact", label: "Contact", width: 18 },
        { key: "item", label: "Item", width: 26 },
        { key: "purchase_date", label: "Purchase Date", width: 14 },
        { key: "due_day", label: "Due Day", width: 10 },
        { key: "inst_count", label: "Installments", width: 12 },
        { key: "monthly", label: "Monthly Inst.", width: 14 },
        { key: "total", label: "Total Amount", width: 14 },
        { key: "dp", label: "Down Payment", width: 14 },
        { key: "recovered", label: "Amount Recovered", width: 16 },
        { key: "overdue", label: "Overdue Amount", width: 14 },
        { key: "remaining", label: "Remaining Amount", width: 16 },
        { key: "status", label: "Status", width: 14 },
        { key: "guarantor", label: "Guarantor", width: 22 },
      ],
      rows
    );
    return sendFile(
      buf,
      `na-${type}-report.xlsx`,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
  }

  if (type === "statement") {
    const { data, error } = await supabase
      .from("v_yearly_financial_statement")
      .select("*")
      .order("year");
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rows = (data ?? []).map((r) => ({
      year: r.year,
      outstanding: Number(r.outstanding),
      gross_profit: Number(r.gross_profit),
      expenses: Number(r.expenses),
      net_profit: Number(r.net_profit),
      customers: r.customer_count,
    }));

    if (format === "pdf") {
      const pdfBytes = await buildTablePdfBytes({
        title: "Yearly Financial Statement (2025 - 2032)",
        columns: [
          { key: "year", label: "Year", width: 70 },
          { key: "outstanding", label: "Outstanding (PKR)", width: 100, align: "right" },
          { key: "gross_profit", label: "Gross Profit (PKR)", width: 100, align: "right" },
          { key: "expenses", label: "Expenses (PKR)", width: 95, align: "right" },
          { key: "net_profit", label: "Net Profit (PKR)", width: 95, align: "right" },
          { key: "customers", label: "Customers", width: 65, align: "right" },
        ],
        rows,
        summaryLine: `GRAND TOTAL | Outstanding: ${formatPKR(rows.reduce((s, r) => s + r.outstanding, 0))} | Net Profit: ${formatPKR(rows.reduce((s, r) => s + r.net_profit, 0))} | Expenses: ${formatPKR(rows.reduce((s, r) => s + r.expenses, 0))}`,
      });
      return sendFile(pdfBytes, "na-yearly-financial-statement.pdf", "application/pdf");
    }

    const buf = buildExcelBuffer(
      "Financial Statement",
      [
        { key: "year", label: "Year", width: 10 },
        { key: "outstanding", label: "Outstanding (PKR)", width: 18 },
        { key: "gross_profit", label: "Gross Profit (PKR)", width: 18 },
        { key: "expenses", label: "Expenses (PKR)", width: 18 },
        { key: "net_profit", label: "Net Profit (PKR)", width: 18 },
        { key: "customers", label: "Customers", width: 12 },
      ],
      rows
    );
    return sendFile(
      buf,
      "na-yearly-financial-statement.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
  }

  if (type === "expenses") {
    let q = supabase
      .from("expenses")
      .select("*, expense_categories(name)")
      .order("year")
      .order("month");
    if (year > 0) q = q.eq("year", year);
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rows = (data ?? []).map((e) => ({
      year: e.year,
      month: MONTH_NAMES[(e.month ?? 1) - 1] || e.month,
      category: (e.expense_categories as { name?: string } | null)?.name || "Other",
      amount: Number(e.amount),
      remarks: e.remarks || "",
    }));

    if (format === "pdf") {
      const pdfBytes = await buildTablePdfBytes({
        title: year > 0 ? `Shop Expenses - ${year}` : "Shop Expenses Report",
        columns: [
          { key: "year", label: "Year", width: 50 },
          { key: "month", label: "Month", width: 75 },
          { key: "category", label: "Category", width: 140 },
          { key: "amount", label: "Amount (PKR)", width: 85, align: "right" },
          { key: "remarks", label: "Remarks", width: 170 },
        ],
        rows,
        summaryLine: `Total Expenses: ${formatPKR(rows.reduce((s, r) => s + r.amount, 0))}`,
      });
      return sendFile(pdfBytes, `na-expenses-${year || "all"}.pdf`, "application/pdf");
    }

    const buf = buildExcelBuffer(
      "Expenses",
      [
        { key: "year", label: "Year", width: 8 },
        { key: "month", label: "Month", width: 14 },
        { key: "category", label: "Category", width: 26 },
        { key: "amount", label: "Amount (PKR)", width: 15 },
        { key: "remarks", label: "Remarks", width: 40 },
      ],
      rows
    );
    return sendFile(
      buf,
      `na-expenses-${year || "all"}.xlsx`,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
  }

  if (type === "stock") {
    const { data, error } = await supabase
      .from("inventory")
      .select("*")
      .eq("is_deleted", false)
      .order("serial_number");
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rows = (data ?? []).map((i) => ({
      sno: i.serial_number,
      brand: i.brand,
      model: i.model,
      ram: i.ram || "",
      storage: i.storage || "",
      qty: Number(i.quantity),
      price: Number(i.price),
      amount: Number(i.amount),
      availability: i.availability,
    }));

    if (format === "pdf") {
      const pdfBytes = await buildTablePdfBytes({
        title: "Stock Inventory Report",
        columns: [
          { key: "sno", label: "S.No", width: 40 },
          { key: "brand", label: "Brand", width: 75 },
          { key: "model", label: "Model", width: 130 },
          { key: "ram", label: "RAM", width: 50 },
          { key: "storage", label: "Storage", width: 55 },
          { key: "qty", label: "Qty", width: 40, align: "right" },
          { key: "price", label: "Price", width: 65, align: "right" },
          { key: "amount", label: "Amount", width: 75, align: "right" },
          { key: "availability", label: "Status", width: 70 },
        ],
        rows,
        summaryLine: `Total Units: ${rows.reduce((s, r) => s + r.qty, 0)} | Stock Value: ${formatPKR(rows.reduce((s, r) => s + r.amount, 0))}`,
      });
      return sendFile(pdfBytes, "na-stock-inventory.pdf", "application/pdf");
    }

    const buf = buildExcelBuffer(
      "Stock Inventory",
      [
        { key: "sno", label: "S.No", width: 8 },
        { key: "brand", label: "Brand", width: 16 },
        { key: "model", label: "Model", width: 26 },
        { key: "ram", label: "RAM", width: 10 },
        { key: "storage", label: "Storage", width: 12 },
        { key: "qty", label: "Qty", width: 8 },
        { key: "price", label: "Price (PKR)", width: 14 },
        { key: "amount", label: "Amount (PKR)", width: 16 },
        { key: "availability", label: "Availability", width: 16 },
      ],
      rows
    );
    return sendFile(
      buf,
      "na-stock-inventory.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
  }

  // collections
  const { data, error } = await supabase
    .from("payments")
    .select("*, na_customers(customer_code, full_name)")
    .order("payment_date", { ascending: false })
    .limit(2000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const rows = (data ?? []).map((p) => ({
    date: p.payment_date,
    customer_id: (p.na_customers as { customer_code?: string } | null)?.customer_code || "",
    customer_name: (p.na_customers as { full_name?: string } | null)?.full_name || "",
    type: p.payment_type,
    method: p.payment_method,
    amount: p.payment_type === "reversal" ? -Number(p.amount) : Number(p.amount),
    reference: p.payment_reference || "",
    remarks: p.remarks || "",
  }));

  if (format === "pdf") {
    const pdfBytes = await buildTablePdfBytes({
      title: "Payment Collection Report",
      landscape: true,
      columns: [
        { key: "date", label: "Date", width: 68 },
        { key: "customer_id", label: "Customer ID", width: 95 },
        { key: "customer_name", label: "Customer", width: 130 },
        { key: "type", label: "Type", width: 78 },
        { key: "method", label: "Method", width: 68 },
        { key: "amount", label: "Amount (PKR)", width: 80, align: "right" },
        { key: "reference", label: "Reference", width: 110 },
        { key: "remarks", label: "Remarks", width: 130 },
      ],
      rows,
      summaryLine: `Net Collected: ${formatPKR(rows.reduce((s, r) => s + r.amount, 0))}`,
    });
    return sendFile(pdfBytes, "na-collections-report.pdf", "application/pdf");
  }

  const buf = buildExcelBuffer(
    "Collections",
    [
      { key: "date", label: "Date", width: 14 },
      { key: "customer_id", label: "Customer ID", width: 20 },
      { key: "customer_name", label: "Customer Name", width: 24 },
      { key: "type", label: "Type", width: 16 },
      { key: "method", label: "Method", width: 14 },
      { key: "amount", label: "Amount (PKR)", width: 15 },
      { key: "reference", label: "Reference", width: 20 },
      { key: "remarks", label: "Remarks", width: 28 },
    ],
    rows
  );
  return sendFile(
    buf,
    "na-collections-report.xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
}
