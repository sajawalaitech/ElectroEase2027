"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FileDown, FilePlus2, Search } from "lucide-react";
import { formatPKR } from "@/lib/installment/money";
import { StatusBadge } from "@/components/StatusBadge";
import type { InstallmentContract } from "@/lib/types/installment";

export default function ContractsPage() {
  const [contracts, setContracts] = useState<InstallmentContract[]>([]);
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (status !== "all") params.set("status", status);
    if (search.trim()) params.set("search", search.trim());

    fetch(`/api/contracts?${params.toString()}`, { signal: controller.signal })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed to load contracts.");
        setContracts(j.data ?? []);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(err instanceof Error ? err.message : "Failed to load contracts.");
        }
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [status, search]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Contracts &amp; Installment Schedules
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            All contracts retain their original agreed fixed installment selling price snapshots.
          </p>
        </div>
        <Link
          href="/contracts/new"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0d5c70] text-sm font-medium text-white hover:bg-[#094757]"
        >
          <FilePlus2 className="h-4 w-4" />
          New Contract
        </Link>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contract no., invoice no., or product..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="overdue">Overdue</option>
          <option value="completed">Completed</option>
          <option value="settled">Settled</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading contracts...</div>
        ) : error ? (
          <div className="p-6 text-sm text-amber-900 bg-amber-50">{error}</div>
        ) : contracts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No contracts found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wide">
                <tr>
                  <th className="px-4 py-3 text-left">Contract / Invoice</th>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Product Snapshot</th>
                  <th className="px-4 py-3 text-right">Term</th>
                  <th className="px-4 py-3 text-right">Fixed Price</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {contracts.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <Link
                        href={`/contracts/${c.id}`}
                        className="font-semibold text-[#0d5c70] hover:underline block"
                      >
                        {c.contract_number}
                      </Link>
                      <span className="text-[11px] text-slate-500">{c.invoice_number}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{c.customer?.full_name ?? "—"}</td>
                    <td className="px-4 py-3 text-slate-700">{c.product_name_snapshot}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.duration_months}m</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatPKR(c.installment_price_snapshot)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700">
                      {formatPKR(c.total_paid)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold">
                      {formatPKR(c.remaining_balance)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={c.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <a
                        href={`/api/contracts/${c.id}/pdf`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#0d5c70]"
                      >
                        <FileDown className="h-4 w-4" />
                        PDF
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
