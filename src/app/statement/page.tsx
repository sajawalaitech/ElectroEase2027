"use client";

import { useEffect, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatNumber, formatPKR } from "@/lib/na/calculations";
import type { YearlyStatementRow } from "@/lib/na/types";

export default function FinancialStatementPage() {
  const [rows, setRows] = useState<YearlyStatementRow[]>([]);
  const [totals, setTotals] = useState({
    outstanding: 0,
    gross_profit: 0,
    expenses: 0,
    net_profit: 0,
    customer_count: 0,
  });
  const [yearFilter, setYearFilter] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/na/statement")
      .then((r) => r.json())
      .then((d) => {
        setRows(d?.rows ?? []);
        if (d?.totals) setTotals(d.totals);
      })
      .finally(() => setLoading(false));
  }, []);

  const visibleRows = yearFilter > 0 ? rows.filter((r) => r.year === yearFilter) : rows;
  const visibleTotals = visibleRows.reduce(
    (acc, r) => ({
      outstanding: acc.outstanding + Number(r.outstanding),
      gross_profit: acc.gross_profit + Number(r.gross_profit),
      expenses: acc.expenses + Number(r.expenses),
      net_profit: acc.net_profit + Number(r.net_profit),
      customer_count: acc.customer_count + Number(r.customer_count),
    }),
    { outstanding: 0, gross_profit: 0, expenses: 0, net_profit: 0, customer_count: 0 }
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
            Yearly Financial Statement
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Automatic annual summary (2025–2032). Net Profit = Gross Profit − Expenses.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(Number(e.target.value))}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
          >
            <option value={0}>All Years (2025–2032)</option>
            {rows.map((r) => (
              <option key={r.year} value={r.year}>
                Year {r.year}
              </option>
            ))}
          </select>
          <a
            href="/api/na/export?type=statement&format=xlsx"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
          </a>
          <a
            href="/api/na/export?type=statement&format=pdf"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b192c] hover:bg-[#16345d] text-white px-3.5 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </a>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 border-l-4 border-l-blue-600 p-5">
          <div className="text-xs font-medium text-slate-500">Total Outstanding</div>
          <div className="text-xl font-bold text-blue-700 mt-1 tabular-nums">
            {loading ? "—" : formatPKR(yearFilter > 0 ? visibleTotals.outstanding : totals.outstanding)}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 border-l-4 border-l-indigo-600 p-5">
          <div className="text-xs font-medium text-slate-500">Total Gross Profit</div>
          <div className="text-xl font-bold text-[#0b192c] mt-1 tabular-nums">
            {loading ? "—" : formatPKR(yearFilter > 0 ? visibleTotals.gross_profit : totals.gross_profit)}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 border-l-4 border-l-orange-500 p-5">
          <div className="text-xs font-medium text-slate-500">Total Expenses</div>
          <div className="text-xl font-bold text-orange-600 mt-1 tabular-nums">
            {loading ? "—" : formatPKR(yearFilter > 0 ? visibleTotals.expenses : totals.expenses)}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 border-l-4 border-l-emerald-500 p-5">
          <div className="text-xs font-medium text-slate-500">Total Net Profit</div>
          <div
            className={`text-xl font-bold mt-1 tabular-nums ${
              (yearFilter > 0 ? visibleTotals.net_profit : totals.net_profit) >= 0
                ? "text-emerald-700"
                : "text-red-600"
            }`}
          >
            {loading ? "—" : formatPKR(yearFilter > 0 ? visibleTotals.net_profit : totals.net_profit)}
          </div>
        </div>
      </div>

      {/* Chart */}
      <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs">
        <h2 className="text-sm font-bold text-[#0b192c] mb-4">
          Gross Profit vs. Expenses vs. Net Profit (PKR)
        </h2>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={visibleRows} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="year" tick={{ fontSize: 12, fill: "#334155" }} />
              <YAxis
                tickFormatter={(v) => `${(Number(v) / 1000000).toFixed(1)}M`}
                tick={{ fontSize: 11, fill: "#64748b" }}
              />
              <Tooltip
                formatter={(value: unknown) => formatPKR(Number(value))}
                contentStyle={{ borderRadius: 12, borderColor: "#cbd5e1", fontSize: 12 }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="gross_profit" name="Gross Profit" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
              <Bar dataKey="expenses" name="Expenses" fill="#ea580c" radius={[4, 4, 0, 0]} />
              <Bar dataKey="net_profit" name="Net Profit" fill="#059669" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Statement Table */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#0b192c] text-white text-left text-xs uppercase tracking-wider">
                <th className="px-5 py-3 font-semibold">Year</th>
                <th className="px-5 py-3 font-semibold text-right">Outstanding</th>
                <th className="px-5 py-3 font-semibold text-right">Gross Profit</th>
                <th className="px-5 py-3 font-semibold text-right">Expenses</th>
                <th className="px-5 py-3 font-semibold text-right">Net Profit</th>
                <th className="px-5 py-3 font-semibold text-right">Customers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.map((r) => (
                <tr key={r.year} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-bold text-[#0b192c]">{r.year}</td>
                  <td className="px-5 py-3 text-right tabular-nums text-blue-700 font-medium">
                    {formatPKR(r.outstanding)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-[#0b192c]">
                    {formatPKR(r.gross_profit)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-orange-600">
                    {formatPKR(r.expenses)}
                  </td>
                  <td
                    className={`px-5 py-3 text-right tabular-nums font-bold ${
                      Number(r.net_profit) >= 0 ? "text-emerald-700" : "text-red-600"
                    }`}
                  >
                    {formatPKR(r.net_profit)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums font-medium text-slate-700">
                    {formatNumber(r.customer_count)}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-100 font-bold text-[#0b192c] border-t-2 border-[#0b192c]">
                <td className="px-5 py-3.5">GRAND TOTAL</td>
                <td className="px-5 py-3.5 text-right tabular-nums text-blue-800">
                  {formatPKR(visibleTotals.outstanding)}
                </td>
                <td className="px-5 py-3.5 text-right tabular-nums">
                  {formatPKR(visibleTotals.gross_profit)}
                </td>
                <td className="px-5 py-3.5 text-right tabular-nums text-orange-700">
                  {formatPKR(visibleTotals.expenses)}
                </td>
                <td
                  className={`px-5 py-3.5 text-right tabular-nums ${
                    visibleTotals.net_profit >= 0 ? "text-emerald-800" : "text-red-700"
                  }`}
                >
                  {formatPKR(visibleTotals.net_profit)}
                </td>
                <td className="px-5 py-3.5 text-right tabular-nums">
                  {formatNumber(visibleTotals.customer_count)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
