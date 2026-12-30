"use client";

import { useEffect, useMemo, useState } from "react";
import { Calculator, CheckCircle2, Info } from "lucide-react";
import { calculateInstallmentPlan, getTodayKarachiISO } from "@/lib/installment/calculator";
import { formatPKR } from "@/lib/installment/money";
import {
  DEFAULT_DOWN_PAYMENT_PCT,
  SUPPORTED_DURATIONS,
  type Product,
  type SupportedDuration,
} from "@/lib/types/installment";

export default function CalculatorPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [installmentPrice, setInstallmentPrice] = useState<string>("150000.00");
  const [cashPrice, setCashPrice] = useState<string>("");
  const [downPaymentPct, setDownPaymentPct] = useState<string>(String(DEFAULT_DOWN_PAYMENT_PCT));
  const [durationMonths, setDurationMonths] = useState<SupportedDuration>(12);
  const [startDate, setStartDate] = useState<string>(() => getTodayKarachiISO());

  useEffect(() => {
    fetch("/api/products")
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((json) => setProducts(json.data ?? []))
      .catch(() => setProducts([]));
  }, []);

  function handleSelectProduct(productId: string) {
    setSelectedProductId(productId);
    const prod = products.find((p) => p.id === productId);
    if (prod) {
      setInstallmentPrice(prod.installment_selling_price);
      setCashPrice(prod.cash_selling_price);
    }
  }

  const calculation = useMemo(() => {
    try {
      return {
        plan: calculateInstallmentPlan({
          installmentPrice,
          downPaymentPct,
          durationMonths,
          startDate,
        }),
        error: null,
      };
    } catch (err) {
      return {
        plan: null,
        error: err instanceof Error ? err.message : "Invalid input.",
      };
    }
  }, [installmentPrice, downPaymentPct, durationMonths, startDate]);

  const plan = calculation.plan;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <Calculator className="h-6 w-6 text-[#0d5c70]" />
          Installment Calculator
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Exact integer-paisa fixed-price calculation engine (PKR). Regular installments are rounded to 2 decimals and the final installment absorbs any remainder.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Controls */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-5 space-y-4 h-fit">
          {products.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
                Load Live Product (Optional)
              </label>
              <select
                value={selectedProductId}
                onChange={(e) => handleSelectProduct(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0d5c70]"
              >
                <option value="">Manual price entry</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatPKR(p.installment_selling_price)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
              Fixed Installment Selling Price (PKR)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={installmentPrice}
              onChange={(e) => setInstallmentPrice(e.target.value)}
              placeholder="e.g. 150000.00"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0d5c70]"
            />
            {cashPrice && (
              <p className="text-xs text-slate-500 mt-1">
                Separate Cash Selling Price: <span className="font-medium tabular-nums">{formatPKR(cashPrice)}</span>
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
              Down Payment Percentage (%)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={downPaymentPct}
                onChange={(e) => setDownPaymentPct(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0d5c70]"
              />
              <button
                type="button"
                onClick={() => setDownPaymentPct("20")}
                className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Reset 20%
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Default business rule is 20%. Overrides require authorized employee approval during contract creation.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
              Duration (Months)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {SUPPORTED_DURATIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDurationMonths(m)}
                  className={`py-2 rounded-lg text-sm font-semibold border transition-colors ${
                    durationMonths === m
                      ? "bg-[#0d5c70] text-white border-[#0d5c70]"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {m} mo
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
              Contract Start Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0d5c70]"
            />
          </div>

          {calculation.error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {calculation.error}
            </div>
          )}
        </div>

        {/* Results */}
        <div className="lg:col-span-8 space-y-5">
          {plan && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Down Payment ({plan.downPaymentPct}%)
                  </div>
                  <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                    {formatPKR(plan.downPaymentAmount)}
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Financed Balance
                  </div>
                  <div className="text-lg font-bold text-[#0d5c70] mt-1 tabular-nums">
                    {formatPKR(plan.financedAmount)}
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Regular Monthly
                  </div>
                  <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                    {formatPKR(plan.regularInstallmentAmount)}
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Final Installment
                  </div>
                  <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                    {formatPKR(plan.finalInstallmentAmount)}
                  </div>
                  {plan.roundingAdjustmentPaisa !== 0n && (
                    <div className="text-[11px] text-amber-700 mt-0.5 tabular-nums">
                      Adj: {plan.roundingAdjustmentPaisa > 0n ? "+" : ""}
                      {formatPKR(plan.roundingAdjustment)}
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>
                    Schedule total{" "}
                    <strong className="tabular-nums">{formatPKR(plan.scheduleTotal)}</strong>{" "}
                    exactly equals financed balance{" "}
                    <strong className="tabular-nums">{formatPKR(plan.financedAmount)}</strong>
                  </span>
                </div>
                <span className="tabular-nums">
                  {plan.firstDueDate} → {plan.maturityDate}
                </span>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="font-semibold text-sm text-slate-900">
                    Complete Preview Schedule ({plan.durationMonths} Installments)
                  </h2>
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Info className="h-3.5 w-3.5" />
                    Exact integer paisa math
                  </span>
                </div>
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wide sticky top-0">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-medium">#</th>
                        <th className="px-4 py-2.5 text-left font-medium">Due Date</th>
                        <th className="px-4 py-2.5 text-right font-medium">Amount Due (PKR)</th>
                        <th className="px-4 py-2.5 text-left font-medium">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {plan.schedule.map((row) => (
                        <tr
                          key={row.installmentNumber}
                          className={row.isFinalInstallment ? "bg-teal-50/50" : ""}
                        >
                          <td className="px-4 py-2.5 font-medium text-slate-700 tabular-nums">
                            {row.installmentNumber}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 tabular-nums">
                            {row.dueDate}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                            {formatPKR(row.amountDue)}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-500">
                            {row.isFinalInstallment
                              ? plan.roundingAdjustmentPaisa !== 0n
                                ? `Final (adjusted ${plan.roundingAdjustmentPaisa > 0n ? "+" : ""}${plan.roundingAdjustment})`
                                : "Final installment"
                              : "Regular"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
