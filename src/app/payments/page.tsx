"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FileDown, RotateCcw, Search } from "lucide-react";
import { formatPKR } from "@/lib/installment/money";
import { StatusBadge } from "@/components/StatusBadge";
import { WhatsAppReceiptButton } from "@/components/WhatsAppReceiptButton";
import type { Employee, InstallmentPayment } from "@/lib/types/installment";

export default function PaymentHistoryPage() {
  const [payments, setPayments] = useState<InstallmentPayment[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [search, setSearch] = useState("");
  const [paymentType, setPaymentType] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [revTarget, setRevTarget] = useState<InstallmentPayment | null>(null);
  const [revReason, setRevReason] = useState("");
  const [revActorId, setRevActorId] = useState("");
  const [revIsRefund, setRevIsRefund] = useState(false);
  const [revBusy, setRevBusy] = useState(false);
  const [revError, setRevError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (paymentType !== "all") params.set("paymentType", paymentType);
    if (search.trim()) params.set("search", search.trim());

    try {
      const [pRes, eRes] = await Promise.all([
        fetch(`/api/payments?${params.toString()}`),
        fetch("/api/employees"),
      ]);
      const pJson = await pRes.json();
      if (!pRes.ok) throw new Error(pJson.error || "Failed to load payments.");
      setPayments(pJson.data ?? []);
      if (eRes.ok) {
        const eJson = await eRes.json();
        setEmployees(eJson.data ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load payment history.");
    } finally {
      setLoading(false);
    }
  }, [paymentType, search]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!revTarget) return;
    setRevBusy(true);
    setRevError(null);
    try {
      const res = await fetch(`/api/payments/${revTarget.id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: revReason,
          actorEmployeeId: revActorId,
          isRefund: revIsRefund,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Reversal failed.");
      setRevTarget(null);
      setRevReason("");
      await load();
    } catch (err) {
      setRevError(err instanceof Error ? err.message : "Reversal failed.");
    } finally {
      setRevBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Payment History</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Immutable financial transaction log. Confirmed payments cannot be deleted — use authorized reversal or refund vouchers.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search receipt no. or payment reference..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
          />
        </div>
        <select
          value={paymentType}
          onChange={(e) => setPaymentType(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All Types</option>
          <option value="down_payment">Down Payment</option>
          <option value="installment">Installment</option>
          <option value="advance">Advance</option>
          <option value="early_settlement">Early Settlement</option>
          <option value="reversal">Reversal</option>
          <option value="refund">Refund</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading payments...</div>
        ) : error ? (
          <div className="p-6 text-sm text-amber-900 bg-amber-50">{error}</div>
        ) : payments.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No payments recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wide">
                <tr>
                  <th className="px-4 py-3 text-left">Receipt / Ref</th>
                  <th className="px-4 py-3 text-left">Contract</th>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Type</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => {
                  const canReverse =
                    p.status === "confirmed" &&
                    p.payment_type !== "reversal" &&
                    p.payment_type !== "refund" &&
                    p.payment_type !== "down_payment";
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{p.receipt_number}</div>
                        <div className="text-[11px] text-slate-500">{p.payment_reference}</div>
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/contracts/${p.contract_id}`}
                          className="text-[#0d5c70] font-medium hover:underline"
                        >
                          {p.contract?.contract_number ?? "Contract"}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{p.customer?.full_name ?? "—"}</td>
                      <td className="px-4 py-3"><StatusBadge status={p.payment_type} /></td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold">
                        {p.payment_type === "reversal" || p.payment_type === "refund" ? "-" : ""}
                        {formatPKR(p.amount)}
                      </td>
                      <td className="px-4 py-3"><StatusBadge status={p.status} /></td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                        <WhatsAppReceiptButton paymentId={p.id} />
                        <a
                          href={`/api/payments/${p.id}/receipt`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#0d5c70] hover:underline"
                        >
                          <FileDown className="h-3.5 w-3.5" /> PDF
                        </a>
                        {canReverse && (
                          <button
                            onClick={() => {
                              setRevTarget(p);
                              setRevError(null);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Reverse
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {revTarget && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleReverse}
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">
              Reverse / Refund {revTarget.receipt_number}
            </h3>
            <p className="text-xs text-slate-600">
              Creates a linked reversal transaction for {formatPKR(revTarget.amount)}, restores installment schedule balances, and posts a reversing journal entry.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Approving Employee
              </label>
              <select
                required
                value={revActorId}
                onChange={(e) => setRevActorId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select authorized employee...</option>
                {employees
                  .filter((e) => e.can_approve_reversal)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name} ({e.role})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reason</label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={revReason}
                onChange={(e) => setRevReason(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={revIsRefund}
                onChange={(e) => setRevIsRefund(e.target.checked)}
              />
              Mark as customer refund payout
            </label>
            {revError && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                {revError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRevTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={revBusy}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-medium hover:bg-rose-700 disabled:opacity-50"
              >
                {revBusy ? "Processing..." : "Confirm Reversal"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
