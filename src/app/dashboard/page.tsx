"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  HelpCircle,
  History,
  Search,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { NaStatusBadge } from "@/components/NaStatusBadge";
import { formatNumber, formatOrdinal, formatPKR } from "@/lib/na/calculations";
import type { CustomerLedgerRow } from "@/lib/na/types";

interface Kpis {
  overdueCustomers: number;
  totalOverdueAmount: number;
  totalOutstanding: number;
  onTrackCustomers: number;
  completedCustomers: number;
  checkDataCustomers: number;
}

export default function DashboardPage() {
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [rows, setRows] = useState<CustomerLedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("OVERDUE");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, custRes] = await Promise.all([
        fetch("/api/na/overview"),
        fetch(
          `/api/na/customers?status=${encodeURIComponent(statusFilter)}&q=${encodeURIComponent(search)}&sort=${sortDir === "desc" ? "overdue_desc" : "overdue_asc"}&limit=2000`
        ),
      ]);
      const ov = await ovRes.json();
      const cu = await custRes.json();
      if (ov?.kpis) setKpis(ov.kpis);
      setRows(cu?.customers ?? []);
      setPage(1);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, sortDir]);

  useEffect(() => {
    const t = setTimeout(loadData, 200);
    return () => clearTimeout(t);
  }, [loadData]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageRows = useMemo(
    () => rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [rows, page]
  );

  const summaryCards = [
    {
      label: "Overdue Customers",
      value: kpis ? formatNumber(kpis.overdueCustomers) : "—",
      icon: AlertTriangle,
      cls: "border-l-4 border-l-red-500",
      valCls: "text-red-600",
    },
    {
      label: "Overdue Amount",
      value: kpis ? formatPKR(kpis.totalOverdueAmount) : "—",
      icon: AlertTriangle,
      cls: "border-l-4 border-l-red-600",
      valCls: "text-red-700",
    },
    {
      label: "Total Outstanding",
      value: kpis ? formatPKR(kpis.totalOutstanding) : "—",
      icon: Wallet,
      cls: "border-l-4 border-l-blue-600",
      valCls: "text-blue-700",
    },
    {
      label: "On Track Customers",
      value: kpis ? formatNumber(kpis.onTrackCustomers) : "—",
      icon: TrendingUp,
      cls: "border-l-4 border-l-sky-500",
      valCls: "text-sky-700",
    },
    {
      label: "Fully Paid Customers",
      value: kpis ? formatNumber(kpis.completedCustomers) : "—",
      icon: CheckCircle2,
      cls: "border-l-4 border-l-emerald-500",
      valCls: "text-emerald-700",
    },
    {
      label: "Check Data",
      value: kpis ? formatNumber(kpis.checkDataCustomers) : "—",
      icon: HelpCircle,
      cls: "border-l-4 border-l-orange-500",
      valCls: "text-orange-600",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
            Installment Monitoring Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Updates automatically from customer accounts and payment transactions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/na/export?type=overdue&format=xlsx"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold shadow-xs"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
          </a>
          <a
            href="/api/na/export?type=overdue&format=pdf"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b192c] hover:bg-[#16345d] text-white px-3.5 py-2 text-xs font-semibold shadow-xs"
          >
            <Download className="h-3.5 w-3.5" /> Export PDF
          </a>
        </div>
      </div>

      {/* 6 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {summaryCards.map(({ label, value, icon: Icon, cls, valCls }) => (
          <div
            key={label}
            className={`rounded-xl bg-white border border-slate-200 p-4 shadow-xs ${cls}`}
          >
            <div className="flex items-center justify-between gap-1 text-xs font-medium text-slate-500">
              <span>{label}</span>
              <Icon className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className={`mt-2 text-lg font-bold tabular-nums ${valCls}`}>
              {value}
            </div>
          </div>
        ))}
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, phone, or item..."
              className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 bg-white focus:border-blue-600 outline-none"
            >
              <option value="OVERDUE">Status: OVERDUE</option>
              <option value="ON TRACK">Status: ON TRACK</option>
              <option value="PAID">Status: PAID</option>
              <option value="PENDING">Status: PENDING</option>
              <option value="CHECK DATA">Status: CHECK DATA</option>
              <option value="CANCELLED">Status: CANCELLED</option>
              <option value="ALL">Status: ALL</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              Overdue {sortDir === "desc" ? "High → Low" : "Low → High"}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#0b192c] text-white text-left text-xs uppercase tracking-wider">
                <th className="px-4 py-3 font-semibold">S.No</th>
                <th className="px-4 py-3 font-semibold">Customer Name</th>
                <th className="px-4 py-3 font-semibold">Contact</th>
                <th className="px-4 py-3 font-semibold">Item</th>
                <th className="px-4 py-3 font-semibold">Due Day</th>
                <th className="px-4 py-3 font-semibold text-right">Monthly Inst.</th>
                <th className="px-4 py-3 font-semibold text-right">Overdue Amount</th>
                <th className="px-4 py-3 font-semibold text-right">Remaining</th>
                <th className="px-4 py-3 font-semibold">Guarantor</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                    Loading installment monitoring data...
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-12 text-center text-slate-500">
                    No customers match the current filter.
                  </td>
                </tr>
              ) : (
                pageRows.map((r) => (
                  <tr key={r.sale_id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {r.serial_number}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#0b192c]">{r.full_name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {r.customer_code}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {r.contact_raw || "—"}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 max-w-[180px] truncate">
                      {r.product_name}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {formatOrdinal(r.due_day)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums text-slate-700">
                      {r.monthly_installment_spec || formatPKR(r.monthly_installment)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-bold tabular-nums text-red-600">
                      {formatPKR(r.overdue_amount)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-semibold tabular-nums text-[#0b192c]">
                      {formatPKR(r.remaining_amount)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-[160px] truncate">
                      {r.guarantor_1 || r.guarantor_2 || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <NaStatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          href={`/customers/${r.customer_id}`}
                          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50"
                          title="View Details"
                        >
                          <Eye className="h-4 w-4" />
                        </Link>
                        <Link
                          href={`/customers/${r.customer_id}#payments`}
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                          title="Payment History"
                        >
                          <History className="h-4 w-4" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 bg-slate-50/50">
          <span>
            Showing {pageRows.length} of {rows.length} customers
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
