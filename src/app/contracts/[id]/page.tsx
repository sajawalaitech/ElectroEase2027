"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  CheckCircle2,
  FileDown,
  HandCoins,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import { formatPKR } from "@/lib/installment/money";
import { StatusBadge } from "@/components/StatusBadge";
import { WhatsAppReceiptButton } from "@/components/WhatsAppReceiptButton";
import type { ContractDetail, Employee } from "@/lib/types/installment";

export default function ContractDetailPage() {
  const params = useParams<{ id: string }>();
  const contractId = params.id;

  const [detail, setDetail] = useState<ContractDetail | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelActorId, setCancelActorId] = useState("");
  const [refundConfirmed, setRefundConfirmed] = useState(true);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, eRes] = await Promise.all([
        fetch(`/api/contracts/${contractId}`),
        fetch("/api/employees"),
      ]);
      const cJson = await cRes.json();
      if (!cRes.ok) throw new Error(cJson.error || "Failed to load contract.");
      setDetail(cJson.data as ContractDetail);
      if (eRes.ok) {
        const eJson = await eRes.json();
        setEmployees(eJson.data ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load contract.");
    } finally {
      setLoading(false);
    }
  }, [contractId]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCancelSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCancelBusy(true);
    setCancelError(null);
    try {
      const res = await fetch(`/api/contracts/${contractId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: cancelReason,
          actorEmployeeId: cancelActorId,
          refundConfirmedPayments: refundConfirmed,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Cancellation failed.");
      setCancelOpen(false);
      await load();
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : "Cancellation failed.");
    } finally {
      setCancelBusy(false);
    }
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading contract schedule...</div>;
  if (error || !detail) {
    return <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">{error ?? "Not found"}</div>;
  }

  const canAct = detail.status === "active" || detail.status === "overdue";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {detail.contract_number}
            </h1>
            <StatusBadge status={detail.status} />
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Invoice {detail.invoice_number} · {detail.product_name_snapshot} ({detail.product_sku_snapshot}) · {detail.customer?.full_name}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/contracts/${detail.id}/pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileDown className="h-4 w-4" />
            Agreement PDF
          </a>
          {canAct && (
            <>
              <Link
                href={`/payments/collect?contractId=${detail.id}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0d5c70] text-sm font-medium text-white hover:bg-[#094757]"
              >
                <HandCoins className="h-4 w-4" />
                Collect Payment
              </Link>
              <Link
                href={`/settlements?contractId=${detail.id}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-teal-300 bg-teal-50 text-sm font-medium text-teal-900 hover:bg-teal-100"
              >
                <ShieldCheck className="h-4 w-4" />
                Early Settle
              </Link>
              <button
                onClick={() => setCancelOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-200 bg-rose-50 text-sm font-medium text-rose-700 hover:bg-rose-100"
              >
                <Ban className="h-4 w-4" />
                Cancel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Snapshot Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          ["Cash Price (Snapshot)", formatPKR(detail.cash_price_snapshot), "text-slate-700"],
          ["Fixed Installment Price", formatPKR(detail.installment_price_snapshot), "text-slate-900"],
          [`Down Payment (${detail.down_payment_pct}%)`, formatPKR(detail.down_payment_amount), "text-slate-900"],
          ["Total Paid", formatPKR(detail.total_paid), "text-emerald-700"],
          ["Remaining Balance", formatPKR(detail.remaining_balance), "text-[#0d5c70]"],
        ].map(([label, value, color]) => (
          <div key={label} className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] uppercase tracking-wide font-semibold text-slate-500">
              {label}
            </div>
            <div className={`text-lg font-bold mt-1 tabular-nums ${color}`}>{value}</div>
          </div>
        ))}
      </div>

      {/* Reconciliation Banner */}
      {detail.reconciliation && (
        <div
          className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
            detail.reconciliation.is_reconciled
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {detail.reconciliation.is_reconciled ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-600" />
            )}
            <span>
              Ledger Reconciliation:{" "}
              <strong>{detail.reconciliation.is_reconciled ? "RECONCILED" : "DISCREPANCY DETECTED"}</strong>
            </span>
          </div>
          <span className="tabular-nums">
            DR {formatPKR(detail.reconciliation.total_debits)} · CR{" "}
            {formatPKR(detail.reconciliation.total_credits)} · AR{" "}
            {formatPKR(detail.reconciliation.ar_ledger_balance)}
          </span>
        </div>
      )}

      {/* Installment Schedule */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex justify-between items-center">
          <h2 className="font-semibold text-sm text-slate-900">
            Installment Schedule ({detail.duration_months} Months)
          </h2>
          <span className="text-xs text-slate-500">
            Regular: {formatPKR(detail.regular_installment_amount)} · Final: {formatPKR(detail.final_installment_amount)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wide">
              <tr>
                <th className="px-4 py-2.5 text-left">#</th>
                <th className="px-4 py-2.5 text-left">Due Date</th>
                <th className="px-4 py-2.5 text-right">Amount Due</th>
                <th className="px-4 py-2.5 text-right">Paid</th>
                <th className="px-4 py-2.5 text-right">Remaining</th>
                <th className="px-4 py-2.5 text-left">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {detail.schedules.map((s) => (
                <tr key={s.id} className={s.status === "overdue" ? "bg-rose-50/40" : ""}>
                  <td className="px-4 py-2.5 font-medium tabular-nums">
                    {s.installment_number}
                    {s.is_final_installment ? " *" : ""}
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{s.due_date}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatPKR(s.amount_due)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">
                    {formatPKR(s.amount_paid)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                    {formatPKR(s.remaining_amount)}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={s.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payments on Contract */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="font-semibold text-sm text-slate-900">Contract Payment Ledger</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wide">
              <tr>
                <th className="px-4 py-2.5 text-left">Receipt</th>
                <th className="px-4 py-2.5 text-left">Reference</th>
                <th className="px-4 py-2.5 text-left">Type</th>
                <th className="px-4 py-2.5 text-left">Method</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {detail.payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{p.receipt_number}</td>
                  <td className="px-4 py-2.5 text-slate-600 text-xs">{p.payment_reference}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={p.payment_type} /></td>
                  <td className="px-4 py-2.5 text-slate-600 uppercase text-xs">{p.payment_method.replaceAll("_", " ")}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-semibold">
                    {p.payment_type === "reversal" || p.payment_type === "refund" ? "-" : ""}
                    {formatPKR(p.amount)}
                  </td>
                  <td className="px-4 py-2.5"><StatusBadge status={p.status} /></td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-3">
                    <WhatsAppReceiptButton paymentId={p.id} />
                    <a
                      href={`/api/payments/${p.id}/receipt`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0d5c70] hover:underline"
                    >
                      <FileDown className="h-3.5 w-3.5" /> Receipt
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cancel Modal */}
      {cancelOpen && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCancelSubmit}
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">Cancel Installment Contract</h3>
            <p className="text-xs text-slate-600">
              This preserves full audit history, posts reversing accounting entries, cancels open schedules, and restocks inventory atomically.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Authorized Employee
              </label>
              <select
                required
                value={cancelActorId}
                onChange={(e) => setCancelActorId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select authorized employee...</option>
                {employees
                  .filter((e) => e.can_cancel_contract)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name} ({e.role})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Cancellation Reason
              </label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={refundConfirmed}
                onChange={(e) => setRefundConfirmed(e.target.checked)}
              />
              Issue linked refund/reversal vouchers for all confirmed payments
            </label>
            {cancelError && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                {cancelError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={cancelBusy}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-medium hover:bg-rose-700 disabled:opacity-50"
              >
                {cancelBusy ? "Cancelling..." : "Confirm Cancellation"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
