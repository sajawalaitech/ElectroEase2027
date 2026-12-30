"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Printer, Search, Eye } from "lucide-react";
import { NaStatusBadge } from "@/components/NaStatusBadge";
import { formatOrdinal, formatPKR } from "@/lib/na/calculations";
import type {
  CustomerLedgerRow,
  NaPaymentRow,
  NaScheduleRow,
} from "@/lib/na/types";

interface Suggestion {
  customer_id: string;
  customer_code: string;
  full_name: string;
  primary_phone: string | null;
  status: string;
}

export default function CustomerSearchPage() {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [customer, setCustomer] = useState<CustomerLedgerRow | null>(null);
  const [payments, setPayments] = useState<NaPaymentRow[]>([]);
  const [schedules, setSchedules] = useState<NaScheduleRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      fetch(`/api/na/search?suggest=1&code=${encodeURIComponent(query)}`)
        .then((r) => r.json())
        .then((d) => setSuggestions(d?.suggestions ?? []))
        .catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [query]);

  const handleLookup = async (codeOverride?: string) => {
    const target = (codeOverride ?? query).trim();
    if (!target) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/na/search?code=${encodeURIComponent(target)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Customer not found");
      setCustomer(data.customer);
      setPayments(data.payments ?? []);
      setSchedules(data.schedules ?? []);
      setQuery(data.customer.customer_code);
    } catch (err) {
      setCustomer(null);
      setPayments([]);
      setSchedules([]);
      setError(err instanceof Error ? err.message : "Lookup failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
            Customer Search &amp; Statement
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Look up any customer by Customer ID (e.g. 2025-NA-JAN-624) to view complete statement.
          </p>
        </div>
        {customer && (
          <div className="flex gap-2">
            <Link
              href={`/customers/${customer.customer_id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-semibold"
            >
              <Eye className="h-3.5 w-3.5" /> Open Full Profile
            </Link>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b192c] hover:bg-[#16345d] text-white px-3.5 py-2 text-xs font-semibold"
            >
              <Printer className="h-3.5 w-3.5" /> Print Statement
            </button>
          </div>
        )}
      </div>

      {/* Search Box */}
      <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs space-y-3 no-print">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleLookup();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              list="customer-id-list"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter Customer ID (e.g. 2025-NA-JAN-624)..."
              className="w-full rounded-xl border border-slate-300 bg-amber-50/40 pl-10 pr-4 py-2.5 text-sm font-mono font-semibold focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none"
            />
            <datalist id="customer-id-list">
              {suggestions.map((s) => (
                <option key={s.customer_id} value={s.customer_code}>
                  {s.full_name} ({s.status})
                </option>
              ))}
            </datalist>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            {loading ? "Searching..." : "Search"}
          </button>
        </form>

        {suggestions.length > 0 && !customer && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            <span className="text-[11px] text-slate-400 mr-1 self-center">Quick select:</span>
            {suggestions.slice(0, 8).map((s) => (
              <button
                key={s.customer_id}
                type="button"
                onClick={() => handleLookup(s.customer_code)}
                className="rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 px-2.5 py-1 text-[11px] font-mono text-slate-700 transition-colors"
              >
                {s.customer_code}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}
      </div>

      {/* Statement Result */}
      {customer && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
            <div className="bg-[#0b192c] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">NA ELECTRONICS — CUSTOMER STATEMENT</h2>
                <p className="text-xs text-blue-200 font-mono">
                  Customer ID: {customer.customer_code} · S.No: {customer.serial_number}
                </p>
              </div>
              <NaStatusBadge status={customer.status} />
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 mb-2">
                  Customer Information
                </h3>
                {[
                  ["Customer Name", customer.full_name],
                  ["Contact", customer.contact_raw || "—"],
                  ["Item", customer.product_name],
                  ["Guarantor I", customer.guarantor_1 || "—"],
                  ["Guarantor II", customer.guarantor_2 || "—"],
                  ["Issued By", customer.issued_by || "—"],
                  ["Delivery Status", customer.delivery_status],
                  ["Due Date", formatOrdinal(customer.due_day)],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-slate-100 pb-1.5 text-xs">
                    <span className="text-slate-500">{k}</span>
                    <span className="font-semibold text-[#0b192c] text-right">{v}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 mb-2">
                  Financial Information
                </h3>
                {[
                  ["Customer Status", customer.status],
                  ["Total Amount", formatPKR(customer.final_selling_amount)],
                  ["Down Payment", formatPKR(customer.down_payment)],
                  ["Monthly Installment", customer.monthly_installment_spec || formatPKR(customer.monthly_installment)],
                  ["No. of Installments", String(customer.number_of_installments ?? "—")],
                  ["Amount Recovered", formatPKR(customer.amount_recovered)],
                  ["Remaining Amount", formatPKR(customer.remaining_amount)],
                  ["Overdue Amount", formatPKR(customer.overdue_amount)],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-slate-100 pb-1.5 text-xs">
                    <span className="text-slate-500">{k}</span>
                    <span
                      className={`font-bold tabular-nums text-right ${
                        k === "Overdue Amount" && customer.overdue_amount > 0
                          ? "text-red-600"
                          : k === "Amount Recovered"
                            ? "text-emerald-700"
                            : "text-[#0b192c]"
                      }`}
                    >
                      {v}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
              <div className="px-5 py-3 bg-[#0b192c] text-white text-xs font-bold uppercase tracking-wider">
                Payment History
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-500">
                    <th className="px-4 py-2">Inst. #</th>
                    <th className="px-4 py-2">Payment Date</th>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2 text-right">Amount Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2 font-mono">
                        {p.payment_type === "down_payment" ? "DP" : p.installment_number ?? "—"}
                      </td>
                      <td className="px-4 py-2">{p.payment_date}</td>
                      <td className="px-4 py-2 capitalize">{p.payment_type.replace("_", " ")}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums text-emerald-700">
                        {p.payment_type === "reversal" ? `-${formatPKR(p.amount)}` : formatPKR(p.amount)}
                      </td>
                    </tr>
                  ))}
                  {payments.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                        No payments recorded.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
              <div className="px-5 py-3 bg-[#0b192c] text-white text-xs font-bold uppercase tracking-wider">
                Installment Schedule (1–24)
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-500">
                    <th className="px-4 py-2">#</th>
                    <th className="px-4 py-2">Due Date</th>
                    <th className="px-4 py-2 text-right">Due</th>
                    <th className="px-4 py-2 text-right">Paid</th>
                    <th className="px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {schedules.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2 font-mono">{s.installment_number}</td>
                      <td className="px-4 py-2">{s.scheduled_due_date}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatPKR(s.amount_due)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-emerald-700">{formatPKR(s.amount_paid)}</td>
                      <td className="px-4 py-2 uppercase text-[10px] font-semibold">{s.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
