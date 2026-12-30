"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, FileDown, HandCoins } from "lucide-react";
import { previewPaymentAllocation } from "@/lib/installment/calculator";
import { formatPKR } from "@/lib/installment/money";
import { StatusBadge } from "@/components/StatusBadge";
import { WhatsAppStatusCard } from "@/components/WhatsAppReceiptButton";
import type {
  ContractDetail,
  Employee,
  InstallmentContract,
  PaymentMethod,
  WhatsAppReceiptResult,
} from "@/lib/types/installment";

function CollectPaymentInner() {
  const searchParams = useSearchParams();
  const initialContractId = searchParams.get("contractId") ?? "";

  const [contracts, setContracts] = useState<InstallmentContract[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [contractId, setContractId] = useState(initialContractId);
  const [detail, setDetail] = useState<ContractDetail | null>(null);
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [paymentReference, setPaymentReference] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    payment_id: string;
    receipt_number: string;
    amount: string;
    remaining_balance: string;
    payment_type: string;
    whatsapp?: WhatsAppReceiptResult | null;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/contracts").then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed to load contracts.");
        return (j.data as InstallmentContract[]).filter(
          (c) => c.status === "active" || c.status === "overdue"
        );
      }),
      fetch("/api/employees").then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed to load employees.");
        return j.data as Employee[];
      }),
    ])
      .then(([ctrs, emps]) => {
        setContracts(ctrs);
        setEmployees(emps);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Load error."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!contractId) {
      setDetail(null);
      return;
    }
    fetch(`/api/contracts/${contractId}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed to load contract.");
        setDetail(j.data as ContractDetail);
      })
      .catch(() => setDetail(null));
  }, [contractId]);

  const allocationPreview = useMemo(() => {
    if (!detail || !amount.trim()) return null;
    try {
      return {
        preview: previewPaymentAllocation(detail.schedules, amount),
        error: null,
      };
    } catch (err) {
      return { preview: null, error: err instanceof Error ? err.message : "Invalid amount." };
    }
  }, [detail, amount]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contractId,
          amount,
          paymentMethod,
          paymentReference: paymentReference.trim(),
          receivedByEmployeeId: employeeId,
          idempotencyKey: crypto.randomUUID(),
          notes: notes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Payment recording failed.");
      setReceipt(json.data);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Payment failed.");
    } finally {
      setSubmitting(false);
    }
  }

  if (receipt) {
    return (
      <div className="max-w-xl mx-auto bg-white rounded-xl border border-emerald-200 p-8 space-y-5">
        <div className="flex items-center gap-3 text-emerald-700">
          <CheckCircle2 className="h-7 w-7" />
          <div>
            <h1 className="text-xl font-bold">Payment Recorded &amp; Allocated</h1>
            <p className="text-sm text-slate-600">
              Receipt {receipt.receipt_number} posted to accounting ledger.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 bg-slate-50 rounded-lg p-4 text-sm border border-slate-200">
          <div>
            <div className="text-xs text-slate-500">Amount Received</div>
            <div className="font-bold text-emerald-700 tabular-nums">{formatPKR(receipt.amount)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Remaining Balance</div>
            <div className="font-bold text-slate-900 tabular-nums">{formatPKR(receipt.remaining_balance)}</div>
          </div>
        </div>
        <WhatsAppStatusCard whatsapp={receipt.whatsapp} />
        <div className="flex flex-wrap gap-3">
          <a
            href={`/api/payments/${receipt.payment_id}/receipt`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0d5c70] text-white text-sm font-medium hover:bg-[#094757]"
          >
            <FileDown className="h-4 w-4" />
            Download Receipt PDF
          </a>
          <Link
            href={`/contracts/${contractId}`}
            className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700"
          >
            View Contract
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <HandCoins className="h-6 w-6 text-[#0d5c70]" />
          Collect Customer Payment
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Supports full, partial, advance, and multi-installment FIFO allocation with row-level locking and duplicate reference protection.
        </p>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-sm text-slate-500">
          Loading active contracts...
        </div>
      ) : loadError ? (
        <div className="bg-amber-50 rounded-xl border border-amber-200 p-5 text-sm text-amber-900">
          {loadError}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4 h-fit">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Active / Overdue Contract
              </label>
              <select
                required
                value={contractId}
                onChange={(e) => setContractId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select contract...</option>
                {contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.contract_number} — {c.customer?.full_name} (Bal: {formatPKR(c.remaining_balance)})
                  </option>
                ))}
              </select>
            </div>

            {detail && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Remaining Balance:</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {formatPKR(detail.remaining_balance)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Regular Installment:</span>
                  <button
                    type="button"
                    onClick={() => setAmount(detail.regular_installment_amount)}
                    className="font-medium text-[#0d5c70] hover:underline tabular-nums"
                  >
                    {formatPKR(detail.regular_installment_amount)} (use)
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Payment Amount (PKR)
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 10000.00"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                  <option value="jazzcash">JazzCash</option>
                  <option value="easypaisa">Easypaisa</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  Received By
                </label>
                <select
                  required
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">Employee...</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Unique Payment Reference
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="e.g. BANK-TRX-20261230-001"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {submitError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !allocationPreview?.preview || Number(allocationPreview.preview.unallocatedRemainder) > 0}
              className="w-full py-2.5 rounded-lg bg-[#0d5c70] text-white text-sm font-semibold hover:bg-[#094757] disabled:opacity-50"
            >
              {submitting ? "Recording Payment..." : "Confirm Payment & Issue Receipt"}
            </button>
          </div>

          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden h-fit">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-semibold text-sm text-slate-900">Live FIFO Allocation Preview</h2>
              {allocationPreview?.preview && (
                <StatusBadge status={allocationPreview.preview.classification} />
              )}
            </div>
            {!allocationPreview?.preview ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {allocationPreview?.error ?? "Select a contract and enter a payment amount to preview allocations."}
              </div>
            ) : (
              <div>
                {Number(allocationPreview.preview.unallocatedRemainder) > 0 && (
                  <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 text-xs text-rose-700">
                    Overpayment warning: PKR {allocationPreview.preview.unallocatedRemainder} exceeds remaining contract balance.
                  </div>
                )}
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wide">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Installment</th>
                      <th className="px-4 py-2.5 text-left">Due Date</th>
                      <th className="px-4 py-2.5 text-right">Prev. Bal</th>
                      <th className="px-4 py-2.5 text-right">Allocated</th>
                      <th className="px-4 py-2.5 text-right">New Bal</th>
                      <th className="px-4 py-2.5 text-left">New Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {allocationPreview.preview.allocations.map((a) => (
                      <tr key={a.scheduleId}>
                        <td className="px-4 py-2.5 font-medium">#{a.installmentNumber}</td>
                        <td className="px-4 py-2.5 tabular-nums">{a.dueDate}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatPKR(a.previousRemaining)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-bold text-emerald-700">
                          {formatPKR(a.allocatedAmount)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatPKR(a.newRemaining)}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={a.newStatus} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

export default function CollectPaymentPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading...</div>}>
      <CollectPaymentInner />
    </Suspense>
  );
}
