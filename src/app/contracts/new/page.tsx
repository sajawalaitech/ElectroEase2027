"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileDown, FilePlus2, ShieldAlert } from "lucide-react";
import { calculateInstallmentPlan, getTodayKarachiISO } from "@/lib/installment/calculator";
import { formatPKR } from "@/lib/installment/money";
import { WhatsAppStatusCard } from "@/components/WhatsAppReceiptButton";
import {
  DEFAULT_DOWN_PAYMENT_PCT,
  SUPPORTED_DURATIONS,
  type Customer,
  type Employee,
  type PaymentMethod,
  type Product,
  type SupportedDuration,
  type WhatsAppReceiptResult,
} from "@/lib/types/installment";

interface CreatedContractResponse {
  contract_id: string;
  contract_number: string;
  invoice_number: string;
  down_payment_receipt_number?: string | null;
  down_payment_amount: string;
  financed_amount: string;
  whatsapp?: WhatsAppReceiptResult | null;
}

export default function NewContractPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [customerId, setCustomerId] = useState("");
  const [productId, setProductId] = useState("");
  const [salesEmployeeId, setSalesEmployeeId] = useState("");
  const [approvedByEmployeeId, setApprovedByEmployeeId] = useState("");
  const [downPaymentPct, setDownPaymentPct] = useState(String(DEFAULT_DOWN_PAYMENT_PCT));
  const [durationMonths, setDurationMonths] = useState<SupportedDuration>(12);
  const [downPaymentMethod, setDownPaymentMethod] = useState<PaymentMethod>("cash");
  const [downPaymentReference, setDownPaymentReference] = useState("");
  const [startDate, setStartDate] = useState(() => getTodayKarachiISO());
  const [notes, setNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedContractResponse | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/customers?verifiedOnly=true").then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed to load customers.");
        return j.data as Customer[];
      }),
      fetch("/api/products").then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed to load products.");
        return j.data as Product[];
      }),
      fetch("/api/employees").then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed to load employees.");
        return j.data as Employee[];
      }),
    ])
      .then(([custs, prods, emps]) => {
        setCustomers(custs);
        setProducts(prods.filter((p) => p.stock_quantity > 0));
        setEmployees(emps);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : "Failed to load master data.");
      })
      .finally(() => setLoading(false));
  }, []);

  const selectedProduct = products.find((p) => p.id === productId);
  const selectedSalesEmp = employees.find((e) => e.id === salesEmployeeId);
  const isDpOverridden = Number(downPaymentPct) !== DEFAULT_DOWN_PAYMENT_PCT;
  const requiresApprover =
    isDpOverridden && !(selectedSalesEmp?.can_override_down_payment ?? false);

  const preview = useMemo(() => {
    if (!selectedProduct) return null;
    try {
      return {
        plan: calculateInstallmentPlan({
          installmentPrice: selectedProduct.installment_selling_price,
          downPaymentPct,
          durationMonths,
          startDate,
        }),
        error: null,
      };
    } catch (err) {
      return { plan: null, error: err instanceof Error ? err.message : "Invalid inputs." };
    }
  }, [selectedProduct, downPaymentPct, durationMonths, startDate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/contracts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId,
          productId,
          salesEmployeeId,
          approvedByEmployeeId: approvedByEmployeeId || null,
          durationMonths,
          downPaymentPct,
          downPaymentMethod,
          downPaymentReference: downPaymentReference.trim() || null,
          startDate,
          notes: notes.trim() || null,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Contract creation failed.");
      setCreated(json.data as CreatedContractResponse);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Contract creation failed.");
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <div className="max-w-2xl mx-auto bg-white rounded-xl border border-emerald-200 p-8 space-y-5">
        <div className="flex items-center gap-3 text-emerald-700">
          <CheckCircle2 className="h-7 w-7" />
          <div>
            <h1 className="text-xl font-bold">Contract Confirmed &amp; Stock Updated</h1>
            <p className="text-sm text-slate-600">
              Immutable pricing snapshot, installment schedule, down payment receipt, and double-entry ledger entries committed atomically.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 bg-slate-50 rounded-lg p-4 text-sm border border-slate-200">
          <div>
            <div className="text-xs text-slate-500">Contract Number</div>
            <div className="font-bold text-slate-900">{created.contract_number}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Sales Invoice</div>
            <div className="font-bold text-slate-900">{created.invoice_number}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Down Payment Collected</div>
            <div className="font-bold text-emerald-700 tabular-nums">
              {formatPKR(created.down_payment_amount)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Financed Balance</div>
            <div className="font-bold text-slate-900 tabular-nums">
              {formatPKR(created.financed_amount)}
            </div>
          </div>
        </div>
        <WhatsAppStatusCard whatsapp={created.whatsapp} />
        <div className="flex flex-wrap gap-3">
          <a
            href={`/api/contracts/${created.contract_id}/pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0d5c70] text-white text-sm font-medium hover:bg-[#094757]"
          >
            <FileDown className="h-4 w-4" />
            Download Agreement &amp; Invoice PDF
          </a>
          <Link
            href={`/contracts/${created.contract_id}`}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50"
          >
            View Schedule &amp; Ledger
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <FilePlus2 className="h-6 w-6 text-[#0d5c70]" />
          Create Installment Contract
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Select a verified customer and in-stock product to lock the current fixed installment selling price and generate the full schedule transactionally.
        </p>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-sm text-slate-500">
          Loading verified customers, products, and employees...
        </div>
      ) : loadError ? (
        <div className="bg-amber-50 rounded-xl border border-amber-200 p-5 text-sm text-amber-900">
          <strong>Database unavailable:</strong> {loadError}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4 h-fit">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                1. Verified Customer
              </label>
              <select
                required
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select verified customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name} ({c.cnic}) — {c.customer_code}
                  </option>
                ))}
              </select>
              {customers.length === 0 && (
                <p className="text-[11px] text-amber-700 mt-1">
                  No verified customers found in database.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                2. Available Product
              </label>
              <select
                required
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select in-stock product...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — Inst: {formatPKR(p.installment_selling_price)} (Qty: {p.stock_quantity})
                  </option>
                ))}
              </select>
              {selectedProduct && (
                <div className="mt-2 rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cash Selling Price:</span>
                    <span className="font-medium tabular-nums">
                      {formatPKR(selectedProduct.cash_selling_price)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Fixed Installment Price:</span>
                    <span className="font-bold text-[#0d5c70] tabular-nums">
                      {formatPKR(selectedProduct.installment_selling_price)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                3. Sales Employee
              </label>
              <select
                required
                value={salesEmployeeId}
                onChange={(e) => setSalesEmployeeId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select employee...</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name} ({emp.role})
                    {emp.can_override_down_payment ? " · DP Override Auth" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  Down Payment (%)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={downPaymentPct}
                  onChange={(e) => setDownPaymentPct(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  Duration (Months)
                </label>
                <select
                  value={durationMonths}
                  onChange={(e) => setDurationMonths(Number(e.target.value) as SupportedDuration)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {SUPPORTED_DURATIONS.map((m) => (
                    <option key={m} value={m}>
                      {m} months
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {isDpOverridden && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                  <ShieldAlert className="h-4 w-4" />
                  Down Payment Override ({downPaymentPct}% vs default 20%)
                </div>
                {requiresApprover && (
                  <select
                    required
                    value={approvedByEmployeeId}
                    onChange={(e) => setApprovedByEmployeeId(e.target.value)}
                    className="w-full rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs bg-white"
                  >
                    <option value="">Select authorized approver...</option>
                    {employees
                      .filter((emp) => emp.can_override_down_payment)
                      .map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.full_name} ({emp.role})
                        </option>
                      ))}
                  </select>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  DP Payment Method
                </label>
                <select
                  value={downPaymentMethod}
                  onChange={(e) => setDownPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="card">Card</option>
                  <option value="cheque">Cheque</option>
                  <option value="jazzcash">JazzCash</option>
                  <option value="easypaisa">Easypaisa</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Down Payment Reference (Optional)
              </label>
              <input
                type="text"
                value={downPaymentReference}
                onChange={(e) => setDownPaymentReference(e.target.value)}
                placeholder="Auto-generated as DP-CTR-... if blank"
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
              disabled={submitting || !preview?.plan}
              className="w-full py-2.5 rounded-lg bg-[#0d5c70] text-white text-sm font-semibold hover:bg-[#094757] disabled:opacity-50"
            >
              {submitting ? "Confirming Contract..." : "Confirm Contract & Deduct Inventory"}
            </button>
          </div>

          {/* Preview Schedule */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden h-fit">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-semibold text-sm text-slate-900">
                Schedule Preview (Server re-validates price &amp; math inside transaction)
              </h2>
            </div>

            {!preview?.plan ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {preview?.error ?? "Select a product to preview dates and exact PKR installments."}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 border-b border-slate-200 text-xs">
                  <div>
                    <div className="text-slate-500">Down Payment</div>
                    <div className="font-bold text-slate-900 tabular-nums mt-0.5">
                      {formatPKR(preview.plan.downPaymentAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Financed</div>
                    <div className="font-bold text-[#0d5c70] tabular-nums mt-0.5">
                      {formatPKR(preview.plan.financedAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Monthly</div>
                    <div className="font-bold text-slate-900 tabular-nums mt-0.5">
                      {formatPKR(preview.plan.regularInstallmentAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Final Month</div>
                    <div className="font-bold text-slate-900 tabular-nums mt-0.5">
                      {formatPKR(preview.plan.finalInstallmentAmount)}
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wide sticky top-0">
                      <tr>
                        <th className="px-4 py-2.5 text-left">#</th>
                        <th className="px-4 py-2.5 text-left">Due Date</th>
                        <th className="px-4 py-2.5 text-right">Amount Due</th>
                        <th className="px-4 py-2.5 text-left">Type</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.plan.schedule.map((row) => (
                        <tr key={row.installmentNumber}>
                          <td className="px-4 py-2 tabular-nums">{row.installmentNumber}</td>
                          <td className="px-4 py-2 tabular-nums">{row.dueDate}</td>
                          <td className="px-4 py-2 text-right font-medium tabular-nums">
                            {formatPKR(row.amountDue)}
                          </td>
                          <td className="px-4 py-2 text-xs text-slate-500">
                            {row.isFinalInstallment ? "Final (adjusted)" : "Regular"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
