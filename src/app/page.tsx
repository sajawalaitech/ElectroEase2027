"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  FilePlus2,
  HandCoins,
  RefreshCw,
  Scale,
  ShieldCheck,
} from "lucide-react";
import { formatPKR, toPaisa } from "@/lib/installment/money";
import { StatusBadge } from "@/components/StatusBadge";
import type { InstallmentContract, LedgerReconciliationRow } from "@/lib/types/installment";

export default function DashboardPage() {
  const [contracts, setContracts] = useState<InstallmentContract[]>([]);
  const [recon, setRecon] = useState<LedgerReconciliationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overdueBusy, setOverdueBusy] = useState(false);
  const [overdueMsg, setOverdueMsg] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [cRes, rRes] = await Promise.all([
        fetch("/api/contracts"),
        fetch("/api/reconciliation"),
      ]);
      const cJson = await cRes.json();
      const rJson = await rRes.json();
      if (!cRes.ok) throw new Error(cJson.error || "Failed to load contracts.");
      if (!rRes.ok) throw new Error(rJson.error || "Failed to load reconciliation.");
      setContracts(cJson.data ?? []);
      setRecon(rJson.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load dashboard data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleRunOverdue() {
    setOverdueBusy(true);
    setOverdueMsg(null);
    try {
      const res = await fetch("/api/overdue/run", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Overdue detection failed.");
      setOverdueMsg(
        `Checked as of ${json.data.as_of_date}: ${json.data.schedules_marked_overdue} schedule(s) and ${json.data.contracts_marked_overdue} contract(s) marked overdue.`
      );
      await loadData();
    } catch (err) {
      setOverdueMsg(err instanceof Error ? err.message : "Failed to run overdue check.");
    } finally {
      setOverdueBusy(false);
    }
  }

  const activeContracts = contracts.filter(
    (c) => c.status === "active" || c.status === "overdue"
  );
  const overdueContracts = contracts.filter((c) => c.status === "overdue");
  const totalOutstandingPaisa = activeContracts.reduce(
    (sum, c) => sum + toPaisa(c.remaining_balance),
    0n
  );
  const totalCollectedPaisa = contracts.reduce(
    (sum, c) => sum + toPaisa(c.total_paid),
    0n
  );
  const unreconciledCount = recon.filter((r) => !r.is_reconciled).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Installment Financing Overview
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Fixed-price PKR installment portfolio, double-entry reconciliation, and overdue control.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleRunOverdue}
            disabled={overdueBusy || Boolean(error)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${overdueBusy ? "animate-spin" : ""}`} />
            Run Overdue Check
          </button>
          <Link
            href="/contracts/new"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0d5c70] text-sm font-medium text-white hover:bg-[#094757]"
          >
            <FilePlus2 className="h-4 w-4" />
            New Contract
          </Link>
        </div>
      </div>

      {overdueMsg && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm text-teal-900">
          {overdueMsg}
        </div>
      )}

      {/* Quick Module Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Active / Overdue Contracts
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {loading || error ? "—" : activeContracts.length}
          </div>
          <div className="text-xs text-rose-600 mt-1">
            {loading || error ? "Database required" : `${overdueContracts.length} overdue`}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Total Collected (PKR)
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-2 tabular-nums">
            {loading || error ? "—" : formatPKR(totalCollectedPaisa)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Down payments + installments
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Outstanding Receivable
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {loading || error ? "—" : formatPKR(totalOutstandingPaisa)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Across active &amp; overdue plans
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Ledger Reconciliation
          </div>
          <div
            className={`text-2xl font-bold mt-2 tabular-nums ${
              loading || error
                ? "text-slate-900"
                : unreconciledCount === 0
                  ? "text-emerald-700"
                  : "text-rose-700"
            }`}
          >
            {loading || error
              ? "—"
              : unreconciledCount === 0
                ? "Balanced"
                : `${unreconciledCount} Alert`}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {loading || error ? "Double-entry AR check" : `${recon.length} contracts audited`}
          </div>
        </div>
      </div>

      {/* Action Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            href: "/calculator",
            title: "Installment Calculator",
            desc: "Exact paisa rounding & 3–24 month schedules",
            icon: Calculator,
          },
          {
            href: "/payments/collect",
            title: "Collect Payment",
            desc: "Full, partial, advance & multi-installment FIFO",
            icon: HandCoins,
          },
          {
            href: "/settlements",
            title: "Early Settlement",
            desc: "Clear full remaining balance atomically",
            icon: ShieldCheck,
          },
          {
            href: "/reconciliation",
            title: "Ledger Reconciliation",
            desc: "Audit payments, allocations & double-entry AR",
            icon: Scale,
          },
        ].map(({ href, title, desc, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group bg-white rounded-xl border border-slate-200 p-5 hover:border-[#0d5c70] transition-colors flex flex-col justify-between"
          >
            <div>
              <div className="h-9 w-9 rounded-lg bg-teal-50 text-[#0d5c70] flex items-center justify-center mb-3">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="font-semibold text-slate-900 text-sm">{title}</h2>
              <p className="text-xs text-slate-600 mt-1">{desc}</p>
            </div>
            <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#0d5c70] group-hover:translate-x-0.5 transition-transform">
              Open <ArrowRight className="h-3.5 w-3.5" />
            </div>
          </Link>
        ))}
      </div>

      {/* Recent Contracts */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-semibold text-slate-900 text-sm">Recent Contracts</h2>
          <Link href="/contracts" className="text-xs font-medium text-[#0d5c70] hover:underline">
            View all
          </Link>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading contracts...</div>
        ) : error ? (
          <div className="p-6 flex items-start gap-3 text-sm text-amber-900 bg-amber-50/60">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-medium">Live database not available</div>
              <p className="text-xs text-amber-800 mt-1">{error}</p>
            </div>
          </div>
        ) : contracts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No installment contracts recorded yet.{" "}
            <Link href="/contracts/new" className="text-[#0d5c70] font-medium hover:underline">
              Create your first contract
            </Link>
            .
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wide">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Contract</th>
                  <th className="px-4 py-3 text-left font-medium">Customer</th>
                  <th className="px-4 py-3 text-left font-medium">Product</th>
                  <th className="px-4 py-3 text-right font-medium">Installment Price</th>
                  <th className="px-4 py-3 text-right font-medium">Remaining</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {contracts.slice(0, 8).map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-medium text-[#0d5c70]">
                      <Link href={`/contracts/${c.id}`} className="hover:underline">
                        {c.contract_number}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{c.customer?.full_name ?? "—"}</td>
                    <td className="px-4 py-3 text-slate-700">{c.product_name_snapshot}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-900">
                      {formatPKR(c.installment_price_snapshot)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900">
                      {formatPKR(c.remaining_balance)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={c.status} />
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
