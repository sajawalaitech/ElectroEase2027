"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Scale } from "lucide-react";
import { formatPKR } from "@/lib/installment/money";
import { StatusBadge } from "@/components/StatusBadge";
import type { LedgerReconciliationRow } from "@/lib/types/installment";

export default function ReconciliationPage() {
  const [rows, setRows] = useState<LedgerReconciliationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/reconciliation")
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed to load reconciliation.");
        setRows(j.data ?? []);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Load error."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <Scale className="h-6 w-6 text-[#0d5c70]" />
          Accounting Ledger Reconciliation
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Cross-verifies contract balances, schedule sums, net payments, payment allocations, and double-entry AR ledger (Account 1200).
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Auditing ledger...</div>
        ) : error ? (
          <div className="p-6 text-sm text-amber-900 bg-amber-50">{error}</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No contracts to reconcile yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wide">
                <tr>
                  <th className="px-4 py-3 text-left">Contract</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">Net Payments</th>
                  <th className="px-4 py-3 text-right">Net Alloc.</th>
                  <th className="px-4 py-3 text-right">AR Ledger</th>
                  <th className="px-4 py-3 text-right">Debits</th>
                  <th className="px-4 py-3 text-right">Credits</th>
                  <th className="px-4 py-3 text-center">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.contract_id} className={r.is_reconciled ? "" : "bg-rose-50/60"}>
                    <td className="px-4 py-3">
                      <Link
                        href={`/contracts/${r.contract_id}`}
                        className="font-semibold text-[#0d5c70] hover:underline"
                      >
                        {r.contract_number}
                      </Link>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatPKR(r.net_payments_sum)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatPKR(r.net_allocations_sum)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium">{formatPKR(r.ar_ledger_balance)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatPKR(r.total_debits)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatPKR(r.total_credits)}</td>
                    <td className="px-4 py-3 text-center">
                      {r.is_reconciled ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" /> OK
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                          <AlertTriangle className="h-4 w-4" /> Alert
                        </span>
                      )}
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
