"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CreditCard,
  MessageCircle,
  Printer,
  RotateCcw,
  Save,
} from "lucide-react";
import { NaStatusBadge } from "@/components/NaStatusBadge";
import { useToast } from "@/components/Toast";
import {
  MONTH_NAMES,
  buildReminderMessage,
  buildWhatsAppUrl,
  formatOrdinal,
  formatPKR,
  getTodayPKT,
  normalizePakistanPhone,
} from "@/lib/na/calculations";
import type {
  CustomerLedgerRow,
  NaPaymentRow,
  NaScheduleRow,
} from "@/lib/na/types";

export default function CustomerProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [customer, setCustomer] = useState<CustomerLedgerRow | null>(null);
  const [payments, setPayments] = useState<NaPaymentRow[]>([]);
  const [schedules, setSchedules] = useState<NaScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);

  const [payForm, setPayForm] = useState({
    amount: "",
    payment_date: getTodayPKT(),
    payment_type: "installment",
    payment_method: "cash",
    payment_reference: "",
    installment_number: "",
    remarks: "",
  });
  const [editForm, setEditForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/na/customers/${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Customer not found");
      setCustomer(data.customer);
      setPayments(data.payments ?? []);
      setSchedules(data.schedules ?? []);
      setEditForm({
        full_name: data.customer.full_name || "",
        contact_raw: data.customer.contact_raw || "",
        guarantor_1: data.customer.guarantor_1 || "",
        guarantor_2: data.customer.guarantor_2 || "",
        issued_by: data.customer.issued_by || "",
        cheque_taken: data.customer.cheque_taken || "No",
        box_taken: data.customer.box_taken || "No",
        delivery_status: data.customer.delivery_status || "delivered",
        product_name: data.customer.product_name || "",
        imei_last_4: data.customer.imei_last_4 || "",
        fine: String(data.customer.fine ?? 0),
        discount: String(data.customer.discount ?? 0),
        remarks: data.customer.customer_remarks || data.customer.sale_remarks || "",
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load", "error");
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    setBusy(true);
    try {
      const res = await fetch("/api/na/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sale_id: customer.sale_id,
          amount: Number(payForm.amount),
          payment_date: payForm.payment_date,
          payment_type: payForm.payment_type,
          payment_method: payForm.payment_method,
          payment_reference: payForm.payment_reference || undefined,
          installment_number: payForm.installment_number
            ? Number(payForm.installment_number)
            : null,
          remarks: payForm.remarks || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Payment failed");
      toast(
        `Payment of ${formatPKR(payForm.amount)} recorded! New balance: ${formatPKR(data.payment.new_remaining)}`,
        "success"
      );
      setPayForm({ ...payForm, amount: "", payment_reference: "", remarks: "" });
      loadProfile();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Payment failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleReverse = async (payId: string) => {
    const reason = window.prompt("Reason for reversing this payment? (Admin only)");
    if (reason === null) return;
    try {
      const res = await fetch(`/api/na/payments/${payId}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Reversal failed");
      toast("Payment reversed via linked reversal entry.", "success");
      loadProfile();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Reversal failed", "error");
    }
  };

  const handleSaveEdit = async () => {
    if (!customer) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/na/customers/${customer.customer_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sale_id: customer.sale_id,
          ...editForm,
          fine: Number(editForm.fine || 0),
          discount: Number(editForm.discount || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Update failed");
      toast("Customer record updated.", "success");
      setEditing(false);
      loadProfile();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleWhatsApp = async () => {
    if (!customer) return;
    const phone =
      customer.primary_phone || normalizePakistanPhone(customer.contact_raw);
    if (!phone) {
      toast("Customer phone number is missing or invalid.", "error");
      return;
    }
    const msg = buildReminderMessage({
      customerName: customer.full_name,
      amount:
        customer.overdue_amount > 0
          ? customer.overdue_amount
          : customer.monthly_installment,
      product: customer.product_name,
      outstanding: customer.remaining_amount,
    });
    await fetch("/api/na/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_id: customer.customer_id,
        sale_id: customer.sale_id,
        recipient_phone: phone,
        message_body: msg,
        status_snapshot: customer.status,
        overdue_amount_snapshot: customer.overdue_amount,
        outstanding_snapshot: customer.remaining_amount,
      }),
    }).catch(() => {});
    window.open(buildWhatsAppUrl(phone, msg), "_blank", "noopener,noreferrer");
  };

  if (loading) {
    return <div className="p-8 text-sm text-slate-500">Loading customer profile...</div>;
  }
  if (!customer) {
    return (
      <div className="p-8 text-sm text-red-600">
        Customer record not found.{" "}
        <Link href="/customers" className="underline">
          Back to Customers
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-3">
          <Link
            href="/customers"
            className="p-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4 text-slate-600" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-[#0b192c]">
                {customer.full_name}
              </h1>
              <NaStatusBadge status={customer.status} />
            </div>
            <p className="text-xs text-slate-500 font-mono">
              S.No {customer.serial_number} · {customer.customer_code}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold"
          >
            {editing ? "Close Edit" : "Edit Record"}
          </button>
          <button
            type="button"
            onClick={handleWhatsApp}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold"
          >
            <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b192c] hover:bg-[#16345d] text-white px-3.5 py-2 text-xs font-semibold"
          >
            <Printer className="h-3.5 w-3.5" /> Print Receipt / Statement
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print:block border-b-2 border-[#0b192c] pb-3 mb-4">
        <h1 className="text-2xl font-bold text-[#0b192c]">NA ELECTRONICS</h1>
        <p className="text-xs text-slate-600">
          Official Customer Installment Statement · {customer.customer_code} · Printed{" "}
          {new Date().toLocaleDateString("en-PK")}
        </p>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <div className="text-xs text-slate-500">Final Selling Amount</div>
          <div className="text-lg font-bold text-[#0b192c] tabular-nums">
            {formatPKR(customer.final_selling_amount)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <div className="text-xs text-slate-500">Amount Recovered</div>
          <div className="text-lg font-bold text-emerald-700 tabular-nums">
            {formatPKR(customer.amount_recovered)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <div className="text-xs text-slate-500">Remaining Balance</div>
          <div className="text-lg font-bold text-blue-700 tabular-nums">
            {formatPKR(customer.remaining_amount)}
          </div>
          {customer.overpaid_amount > 0 && (
            <div className="text-[11px] text-orange-600">
              Historical Overpaid: {formatPKR(customer.overpaid_amount)}
            </div>
          )}
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <div className="text-xs text-slate-500">Overdue Amount</div>
          <div className="text-lg font-bold text-red-600 tabular-nums">
            {formatPKR(customer.overdue_amount)}
          </div>
        </div>
      </div>

      {/* Edit Panel */}
      {editing && (
        <div className="rounded-2xl bg-white border border-blue-200 p-5 space-y-4 no-print">
          <h3 className="text-sm font-bold text-[#0b192c]">Edit Customer &amp; Sale Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {([
              ["full_name", "Customer Name"],
              ["contact_raw", "Contact Number"],
              ["product_name", "Product Name"],
              ["imei_last_4", "IMEI Last 4"],
              ["guarantor_1", "Guarantor I"],
              ["guarantor_2", "Guarantor II"],
              ["issued_by", "Issued By"],
              ["fine", "Fine / Adj."],
              ["discount", "Discount"],
              ["cheque_taken", "Cheque Taken"],
              ["box_taken", "Box Taken"],
              ["remarks", "Remarks"],
            ] as const).map(([key, label]) => (
              <div key={key}>
                <label className="block font-semibold text-slate-600 mb-1">{label}</label>
                <input
                  value={editForm[key] ?? ""}
                  onChange={(e) => setEditForm({ ...editForm, [key]: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>
            ))}
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Delivery Status</label>
              <select
                value={editForm.delivery_status}
                onChange={(e) => setEditForm({ ...editForm, delivery_status: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm bg-white"
              >
                <option value="delivered">Delivered</option>
                <option value="pending">Pending</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveEdit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-semibold"
            >
              <Save className="h-3.5 w-3.5" /> Save Changes
            </button>
          </div>
        </div>
      )}

      {/* Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-2.5 text-sm">
          <h2 className="text-xs font-bold uppercase tracking-wider text-blue-700 mb-2">
            Customer &amp; Product Details
          </h2>
          {[
            ["Contact", customer.contact_raw || "—"],
            ["Product", customer.product_name],
            ["IMEI (Last 4)", customer.imei_last_4 || "—"],
            ["Purchase Date", customer.purchase_date || "—"],
            ["Delivery Status", customer.delivery_status],
            ["Guarantor I", customer.guarantor_1 || "—"],
            ["Guarantor II", customer.guarantor_2 || "—"],
            ["Issued By", customer.issued_by || "—"],
            ["Cheque / Box Taken", `${customer.cheque_taken} / ${customer.box_taken}`],
            ["Remarks", customer.customer_remarks || customer.sale_remarks || "—"],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-slate-100 pb-1.5 text-xs">
              <span className="text-slate-500">{k}</span>
              <span className="font-semibold text-[#0b192c] text-right">{v}</span>
            </div>
          ))}
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-2.5 text-sm">
          <h2 className="text-xs font-bold uppercase tracking-wider text-blue-700 mb-2">
            Installment Financial Summary
          </h2>
          {[
            ["Market Price (Cost)", formatPKR(customer.market_price)],
            ["Selling Price", formatPKR(customer.selling_price)],
            ["Discount", formatPKR(customer.discount)],
            ["Fine / Adjustment", formatPKR(customer.fine)],
            ["Down Payment", formatPKR(customer.down_payment)],
            ["Due Day / Starting Month", `${formatOrdinal(customer.due_day)} · ${customer.starting_month ? MONTH_NAMES[customer.starting_month - 1] : "—"}`],
            ["No. of Installments", String(customer.number_of_installments ?? "—")],
            ["Monthly Installment", customer.monthly_installment_spec || formatPKR(customer.monthly_installment)],
            ["Installments Paid", String(customer.installments_paid)],
            ["Gross Profit", formatPKR(customer.gross_profit)],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-slate-100 pb-1.5 text-xs">
              <span className="text-slate-500">{k}</span>
              <span className="font-semibold text-[#0b192c] tabular-nums text-right">{v}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Record Payment Form */}
      {customer.status !== "CANCELLED" && customer.remaining_amount > 0 && (
        <div className="rounded-2xl bg-white border border-emerald-200 shadow-xs p-5 no-print">
          <div className="flex items-center gap-2 mb-3">
            <CreditCard className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-[#0b192c]">Record Payment</h2>
          </div>
          <form onSubmit={handleRecordPayment} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (PKR) *</label>
              <input
                required
                type="number"
                min="1"
                step="any"
                max={customer.remaining_amount}
                value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                placeholder={String(customer.monthly_installment || customer.remaining_amount)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Date *</label>
              <input
                required
                type="date"
                value={payForm.payment_date}
                onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
              <select
                value={payForm.payment_type}
                onChange={(e) => setPayForm({ ...payForm, payment_type: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white"
              >
                <option value="installment">Installment</option>
                <option value="advance">Advance</option>
                <option value="down_payment">Down Payment</option>
                <option value="fine_payment">Fine Payment</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Method</label>
              <select
                value={payForm.payment_method}
                onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white"
              >
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="jazzcash">JazzCash</option>
                <option value="easypaisa">EasyPaisa</option>
                <option value="card">Card</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Reference / Remarks</label>
              <input
                value={payForm.payment_reference}
                onChange={(e) => setPayForm({ ...payForm, payment_reference: e.target.value })}
                placeholder="Receipt # / note"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 px-4 text-sm disabled:opacity-50"
            >
              {busy ? "Saving..." : "Record Payment"}
            </button>
          </form>
        </div>
      )}

      {/* Payment History Table */}
      <div id="payments" className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 bg-[#0b192c] text-white text-xs font-bold uppercase tracking-wider">
          Payment History ({payments.length} transactions)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-left uppercase text-slate-500">
                <th className="px-4 py-2.5">Inst. #</th>
                <th className="px-4 py-2.5">Payment Date</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Method</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5">Reference</th>
                <th className="px-4 py-2.5">Remarks</th>
                <th className="px-4 py-2.5 text-right no-print">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                    No payments recorded yet.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr
                    key={p.id}
                    className={
                      p.is_reversed || p.payment_type === "reversal"
                        ? "bg-red-50/40 text-slate-400"
                        : "hover:bg-slate-50"
                    }
                  >
                    <td className="px-4 py-2.5 font-mono">
                      {p.payment_type === "down_payment" ? "DP" : p.installment_number ?? "—"}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{p.payment_date}</td>
                    <td className="px-4 py-2.5 capitalize">
                      {p.payment_type.replace("_", " ")}
                      {p.is_reversed && (
                        <span className="ml-1.5 text-[10px] font-bold text-red-600">(REVERSED)</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 capitalize">{p.payment_method.replace("_", " ")}</td>
                    <td
                      className={`px-4 py-2.5 text-right font-bold tabular-nums ${
                        p.payment_type === "reversal" ? "text-red-600" : "text-emerald-700"
                      }`}
                    >
                      {p.payment_type === "reversal" ? `-${formatPKR(p.amount)}` : formatPKR(p.amount)}
                    </td>
                    <td className="px-4 py-2.5 font-mono">{p.payment_reference || "—"}</td>
                    <td className="px-4 py-2.5">{p.remarks || "—"}</td>
                    <td className="px-4 py-2.5 text-right no-print">
                      {!p.is_reversed && p.payment_type !== "reversal" && (
                        <button
                          type="button"
                          onClick={() => handleReverse(p.id)}
                          className="inline-flex items-center gap-1 text-red-600 hover:underline font-medium"
                          title="Reverse payment (Admin only)"
                        >
                          <RotateCcw className="h-3 w-3" /> Reverse
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 24-Month Installment Schedule */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 bg-[#0b192c] text-white text-xs font-bold uppercase tracking-wider">
          Installment Schedule ({schedules.length} installments)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-left uppercase text-slate-500">
                <th className="px-4 py-2.5">#</th>
                <th className="px-4 py-2.5">Scheduled Due Date</th>
                <th className="px-4 py-2.5 text-right">Amount Due</th>
                <th className="px-4 py-2.5 text-right">Amount Paid</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {schedules.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono font-semibold">{s.installment_number}</td>
                  <td className="px-4 py-2.5">{s.scheduled_due_date}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatPKR(s.amount_due)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-emerald-700">
                    {formatPKR(s.amount_paid)}
                  </td>
                  <td className="px-4 py-2.5 uppercase font-semibold text-[10px]">
                    <span
                      className={`px-2 py-0.5 rounded-full border ${
                        s.status === "paid"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : s.status === "overdue"
                            ? "bg-red-50 text-red-700 border-red-200"
                            : s.status === "partial"
                              ? "bg-orange-50 text-orange-700 border-orange-200"
                              : "bg-slate-50 text-slate-600 border-slate-200"
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-500">{s.remarks || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
