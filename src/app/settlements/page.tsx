"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, FileDown, ShieldCheck } from "lucide-react";
import { calculateEarlySettlementQuote } from "@/lib/installment/calculator";
import { formatPKR } from "@/lib/installment/money";
import { WhatsAppStatusCard } from "@/components/WhatsAppReceiptButton";
import type {
  ContractDetail,
  Employee,
  InstallmentContract,
  PaymentMethod,
  WhatsAppReceiptResult,
} from "@/lib/types/installment";

function EarlySettlementInner() {
  const searchParams = useSearchParams();
  const initialContractId = searchParams.get("contractId") ?? "";

  const [contracts, setContracts] = useState<InstallmentContract[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [contractId, setContractId] = useState(initialContractId);
  const [detail, setDetail] = useState<ContractDetail | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("bank_transfer");
  const [paymentReference, setPaymentReference] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    contract_id: string;
    contract_number: string;
    payment_id: string;
    receipt_number: string;
    settled_amount: string;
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

  const quote = useMemo(() => {
    if (!detail) return null;
    return calculateEarlySettlementQuote(detail.schedules);
  }, [detail]);

  async function handleSettle(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`/api/contracts/${contractId}/settle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentMethod,
          paymentReference: paymentReference.trim(),
          receivedByEmployeeId: employeeId,
          notes: notes.trim() || null,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Early settlement failed.");
      setResult(json.data);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Settlement failed.");
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    return (
      <div className="max-w-xl mx-auto bg-white rounded-xl border border-emerald-200 p-8 space-y-5">
        <div className="flex items-center gap-3 text-emerald-700">
          <CheckCircle2 className="h-7 w-7" />
          <div>
            <h1 className="text-xl font-bold">Contract Settled in Full</h1>
            <p className="text-sm text-slate-600">
              {result.contract_number} is now closed with zero remaining balance.
            </p>
          </div>
        </div>
        <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 text-sm flex justify-between">
          <span className="text-slate-600">Final Settlement Paid:</span>
          <span className="font-bold text-emerald-700 tabular-nums">
            {formatPKR(result.settled_amount)}
          </span>
        </div>
        <WhatsAppStatusCard whatsapp={result.whatsapp} />
        <div className="flex flex-wrap gap-3">
          <a
            href={`/api/payments/${result.payment_id}/receipt`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0d5c70] text-white text-sm font-medium"
          >
            <FileDown className="h-4 w-4" />
            Settlement Receipt PDF
          </a>
          <Link
            href={`/contracts/${result.contract_id}`}
            className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700"
          >
            View Closed Contract
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-[#0d5c70]" />
          Early Settlement
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Closes all remaining open installments atomically at the exact outstanding fixed-price balance.
        </p>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-sm text-slate-500">
          Loading open contracts...
        </div>
      ) : loadError ? (
        <div className="bg-amber-50 rounded-xl border border-amber-200 p-5 text-sm text-amber-900">
          {loadError}
        </div>
      ) : (
        <form onSubmit={handleSettle} className="max-w-2xl bg-white rounded-xl border border-slate-200 p-6 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
              Select Active / Overdue Contract
            </label>
            <select
              required
              value={contractId}
              onChange={(e) => setContractId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">Choose contract to settle...</option>
              {contracts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.contract_number} — {c.customer?.full_name} ({formatPKR(c.remaining_balance)})
                </option>
              ))}
            </select>
          </div>

          {detail && quote && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">Overdue Installments ({quote.overdueInstallmentCount}):</span>
                <span className="font-medium text-rose-700 tabular-nums">{formatPKR(quote.overdueAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Future Installments ({quote.futureInstallmentCount}):</span>
                <span className="font-medium text-slate-900 tabular-nums">{formatPKR(quote.futureAmount)}</span>
              </div>
              <div className="pt-2 border-t border-teal-200 flex justify-between text-base font-bold">
                <span className="text-teal-950">Exact Early Settlement Payoff:</span>
                <span className="text-[#0d5c70] tabular-nums">{formatPKR(quote.totalRemainingAmount)}</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
                <option value="cheque">Cheque</option>
                <option value="card">Card</option>
                <option value="jazzcash">JazzCash</option>
                <option value="easypaisa">Easypaisa</option>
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
              Unique Settlement Reference
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder="e.g. SETL-BANK-20261230-001"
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
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !detail || !quote || Number(quote.totalRemainingAmount) <= 0}
            className="w-full py-2.5 rounded-lg bg-[#0d5c70] text-white text-sm font-semibold hover:bg-[#094757] disabled:opacity-50"
          >
            {submitting ? "Settling Contract..." : "Confirm Full Early Settlement"}
          </button>
        </form>
      )}
    </div>
  );
}

export default function EarlySettlementPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading...</div>}>
      <EarlySettlementInner />
    </Suspense>
  );
}
