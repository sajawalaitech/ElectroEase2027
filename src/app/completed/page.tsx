"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Download, Eye, FileSpreadsheet, Search } from "lucide-react";
import { formatNumber, formatPKR } from "@/lib/na/calculations";
import type { CustomerLedgerRow } from "@/lib/na/types";

export default function CompletedInstallmentsPage() {
  const [rows, setRows] = useState<CustomerLedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 30;

  useEffect(() => {
    fetch("/api/na/customers?status=PAID&sort=serial_asc&limit=2000")
      .then((r) => r.json())
      .then((d) => setRows(d?.customers ?? []))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.customer_code.toLowerCase().includes(q) ||
        r.full_name.toLowerCase().includes(q) ||
        (r.contact_raw || "").toLowerCase().includes(q) ||
        r.product_name.toLowerCase().includes(q)
    );
  }, [rows, search]);

  const totalRecovered = useMemo(
    () => filtered.reduce((s, r) => s + Number(r.amount_recovered ?? 0), 0),
    [filtered]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
            Complete Installments
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Automatically displays customers whose installment balance is fully paid (remaining &lt; PKR 1).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/na/export?type=completed&format=xlsx"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
          </a>
          <a
            href="/api/na/export?type=completed&format=pdf"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b192c] hover:bg-[#16345d] text-white px-3.5 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> Export PDF
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 border-l-4 border-l-emerald-500 p-5 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">
              Total Completed Customers
            </div>
            <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
              {loading ? "—" : formatNumber(filtered.length)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" />
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 border-l-4 border-l-blue-600 p-5 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">
              Total Amount Recovered
            </div>
            <div className="text-2xl font-bold text-[#0b192c] mt-1 tabular-nums">
              {loading ? "—" : formatPKR(totalRecovered)}
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100">
          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search completed customer ID, name, phone, item..."
              className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-blue-600 outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#0b192c] text-white text-left text-xs uppercase tracking-wider">
                <th className="px-4 py-3 font-semibold">S.No</th>
                <th className="px-4 py-3 font-semibold">Customer ID</th>
                <th className="px-4 py-3 font-semibold">Customer Name</th>
                <th className="px-4 py-3 font-semibold">Contact</th>
                <th className="px-4 py-3 font-semibold">Item</th>
                <th className="px-4 py-3 font-semibold">Purchase Date</th>
                <th className="px-4 py-3 font-semibold text-center">Inst.</th>
                <th className="px-4 py-3 font-semibold text-right">Total Amount</th>
                <th className="px-4 py-3 font-semibold text-right">Recovered</th>
                <th className="px-4 py-3 font-semibold">Guarantor</th>
                <th className="px-4 py-3 font-semibold text-right">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                    Loading completed customers...
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                    No completed installment accounts found.
                  </td>
                </tr>
              ) : (
                pageRows.map((r) => (
                  <tr key={r.sale_id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {r.serial_number}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-medium text-blue-700 whitespace-nowrap">
                      {r.customer_code}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#0b192c]">
                      {r.full_name}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {r.contact_raw || "—"}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 max-w-[180px] truncate">
                      {r.product_name}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {r.purchase_date || "—"}
                    </td>
                    <td className="px-4 py-3 text-center text-xs tabular-nums">
                      {r.number_of_installments}
                    </td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums text-[#0b192c] font-medium">
                      {formatPKR(r.final_selling_amount)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums text-emerald-700 font-bold">
                      {formatPKR(r.amount_recovered)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-[150px] truncate">
                      {r.guarantor_1 || r.guarantor_2 || "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/customers/${r.customer_id}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 px-2.5 py-1 text-xs font-semibold"
                      >
                        <Eye className="h-3.5 w-3.5" /> View
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 bg-slate-50/50">
          <span>
            Showing {pageRows.length} of {filtered.length} completed customers
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1 disabled:opacity-40"
            >
              Prev
            </button>
            <span>
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
