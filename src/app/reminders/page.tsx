"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ExternalLink,
  MessageCircle,
  Search,
  Send,
  X,
  AlertCircle,
  Clock,
} from "lucide-react";
import { NaStatusBadge } from "@/components/NaStatusBadge";
import { useToast } from "@/components/Toast";
import {
  DEFAULT_REMINDER_TEMPLATE,
  buildReminderMessage,
  buildWhatsAppUrl,
  formatPKR,
  normalizePakistanPhone,
} from "@/lib/na/calculations";
import type { ReminderLog } from "@/lib/na/types";

interface ReminderCandidate {
  customer_id: string;
  sale_id: string;
  serial_number: number;
  customer_code: string;
  full_name: string;
  contact_raw: string | null;
  primary_phone: string | null;
  product_name: string;
  status: string;
  installments_paid: number;
  amount_recovered: number;
  remaining_amount: number;
  overdue_amount: number;
  monthly_installment: number;
  due_day: number | null;
}

export default function RemindersPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<ReminderCandidate[]>([]);
  const [logs, setLogs] = useState<ReminderLog[]>([]);
  const [template, setTemplate] = useState(DEFAULT_REMINDER_TEMPLATE);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Modal state
  const [active, setActive] = useState<ReminderCandidate | null>(null);
  const [phoneInput, setPhoneInput] = useState("");
  const [messageInput, setMessageInput] = useState("");
  const [sending, setSending] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/na/reminders");
      const data = await res.json();
      setRows(data?.reminders ?? []);
      setLogs(data?.recentLogs ?? []);
      if (data?.settings?.reminder_template) {
        setTemplate(data.settings.reminder_template);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.full_name.toLowerCase().includes(q) ||
        r.customer_code.toLowerCase().includes(q) ||
        (r.contact_raw || "").toLowerCase().includes(q) ||
        r.product_name.toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  const openModal = (r: ReminderCandidate) => {
    const normalized = r.primary_phone || normalizePakistanPhone(r.contact_raw) || "";
    const dueAmt = r.overdue_amount > 0 ? r.overdue_amount : r.monthly_installment;
    setActive(r);
    setPhoneInput(normalized);
    setMessageInput(
      buildReminderMessage({
        template,
        customerName: r.full_name,
        amount: dueAmt,
        product: r.product_name,
        outstanding: r.remaining_amount,
      })
    );
  };

  const handleOpenWhatsApp = async () => {
    if (!active) return;
    const normalized = normalizePakistanPhone(phoneInput);
    if (!normalized) {
      toast("Please enter a valid Pakistani mobile number (e.g. 0300-1234567).", "error");
      return;
    }

    setSending(true);
    try {
      // Log reminder attempt — NEVER marks payment as received!
      const res = await fetch("/api/na/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: active.customer_id,
          sale_id: active.sale_id,
          recipient_phone: normalized,
          message_body: messageInput,
          channel: "whatsapp",
          status_snapshot: active.status,
          overdue_amount_snapshot: active.overdue_amount,
          outstanding_snapshot: active.remaining_amount,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d?.error || "Could not log reminder");
      }

      const url = buildWhatsAppUrl(normalized, messageInput);
      window.open(url, "_blank", "noopener,noreferrer");
      toast(
        "WhatsApp opened & reminder logged. Payment status remains unchanged until recorded.",
        "info"
      );
      setActive(null);
      loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to open reminder", "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
            Payment Reminders (WhatsApp)
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Active customers with remaining balances. Edit any message before launching WhatsApp.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          Opening WhatsApp never marks a payment as received.
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, phone, or product..."
              className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-blue-600 outline-none"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold bg-white"
          >
            <option value="ALL">All Active ({rows.length})</option>
            <option value="OVERDUE">OVERDUE Only</option>
            <option value="ON TRACK">ON TRACK Only</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#0b192c] text-white text-left text-xs uppercase tracking-wider">
                <th className="px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Customer Name</th>
                <th className="px-4 py-3 font-semibold">Contact Number</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-center">Inst. Paid</th>
                <th className="px-4 py-3 font-semibold text-right">Total Received</th>
                <th className="px-4 py-3 font-semibold text-right">Remaining</th>
                <th className="px-4 py-3 font-semibold text-right">Overdue</th>
                <th className="px-4 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    Loading reminders...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    No active customers require reminders right now.
                  </td>
                </tr>
              ) : (
                filtered.map((r, idx) => {
                  const hasValidPhone = Boolean(
                    r.primary_phone || normalizePakistanPhone(r.contact_raw)
                  );
                  return (
                    <tr key={r.sale_id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 text-xs text-slate-500">{idx + 1}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0b192c]">{r.full_name}</div>
                        <div className="text-[11px] text-slate-400">
                          {r.customer_code} · {r.product_name}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {r.contact_raw || (
                          <span className="text-orange-600 font-medium">Missing number</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <NaStatusBadge status={r.status} />
                      </td>
                      <td className="px-4 py-3 text-center text-xs font-semibold tabular-nums">
                        {r.installments_paid}
                      </td>
                      <td className="px-4 py-3 text-right text-xs tabular-nums text-emerald-700 font-medium">
                        {formatPKR(r.amount_recovered)}
                      </td>
                      <td className="px-4 py-3 text-right text-xs tabular-nums font-semibold text-[#0b192c]">
                        {formatPKR(r.remaining_amount)}
                      </td>
                      <td className="px-4 py-3 text-right text-xs tabular-nums font-bold text-red-600">
                        {formatPKR(r.overdue_amount)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openModal(r)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                            hasValidPhone
                              ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                              : "bg-orange-100 hover:bg-orange-200 text-orange-800"
                          }`}
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {hasValidPhone ? "Send Reminder" : "Check Number"}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Reminder History */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5">
        <div className="flex items-center gap-2 mb-3">
          <Clock className="h-4 w-4 text-blue-600" />
          <h2 className="text-sm font-bold text-[#0b192c]">Recent Reminder Log</h2>
        </div>
        {logs.length === 0 ? (
          <p className="text-xs text-slate-500">No reminders logged yet.</p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {logs.slice(0, 15).map((l) => (
              <div
                key={l.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-[#0b192c]">
                    +{l.recipient_phone}
                  </span>
                  <span className="text-slate-500 ml-2 truncate">
                    {l.message_body.slice(0, 110)}...
                  </span>
                </div>
                <span className="text-[11px] text-slate-400 whitespace-nowrap">
                  {new Date(l.created_at).toLocaleString("en-PK")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Editable WhatsApp Reminder Modal */}
      {active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="bg-[#0b192c] px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageCircle className="h-5 w-5 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-bold">Send WhatsApp Reminder</h3>
                  <p className="text-[11px] text-blue-200">{active.full_name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActive(null)}
                className="p-1 hover:bg-white/10 rounded-lg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Recipient WhatsApp Number
                </label>
                <input
                  type="text"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="923001234567 or 0300-1234567"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-mono focus:border-blue-600 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Editable Reminder Message
                </label>
                <textarea
                  rows={5}
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm leading-relaxed focus:border-blue-600 outline-none"
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 bg-slate-50 rounded-xl p-3">
                <span>Overdue: <strong className="text-red-600">{formatPKR(active.overdue_amount)}</strong></span>
                <span>Outstanding: <strong className="text-[#0b192c]">{formatPKR(active.remaining_amount)}</strong></span>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActive(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={handleOpenWhatsApp}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sending ? "Opening..." : "Log & Open WhatsApp"}
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
