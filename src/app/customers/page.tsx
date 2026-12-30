"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Download,
  Eye,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { NaStatusBadge } from "@/components/NaStatusBadge";
import { useToast } from "@/components/Toast";
import {
  MONTH_NAMES,
  formatOrdinal,
  formatPKR,
  getTodayPKT,
} from "@/lib/na/calculations";
import type { CustomerLedgerRow, InventoryItem } from "@/lib/na/types";

function CustomersDataInner() {
  const { toast } = useToast();
  const params = useSearchParams();
  const [rows, setRows] = useState<CustomerLedgerRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sort, setSort] = useState("serial_desc");
  const [stockItems, setStockItems] = useState<InventoryItem[]>([]);
  const [showAdd, setShowAdd] = useState(params.get("new") === "1");
  const [confirmDelete, setConfirmDelete] = useState<CustomerLedgerRow | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const today = getTodayPKT();
  const nextMonth = ((Number(today.slice(5, 7)) % 12) + 1);

  const [form, setForm] = useState({
    full_name: "",
    contact_raw: "",
    guarantor_1: "",
    guarantor_2: "",
    issued_by: "Naseer",
    cheque_taken: "No",
    box_taken: "No",
    remarks: "",
    inventory_id: "",
    imei_last_4: "",
    delivery_status: "delivered" as "pending" | "delivered" | "cancelled",
    product_name: "",
    purchase_date: today,
    market_price: "",
    selling_price: "",
    discount: "0",
    fine: "0",
    due_day: "10",
    starting_month: String(nextMonth),
    number_of_installments: "6",
    monthly_installment: "",
    down_payment: "0",
    down_payment_method: "cash",
  });

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/na/customers?q=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}&sort=${sort}&page=${page}&limit=30`
      );
      const data = await res.json();
      setRows(data?.customers ?? []);
      setTotal(data?.total ?? 0);
      setTotalPages(data?.totalPages ?? 1);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, sort, page]);

  useEffect(() => {
    const t = setTimeout(loadCustomers, 200);
    return () => clearTimeout(t);
  }, [loadCustomers]);

  useEffect(() => {
    if (showAdd) {
      fetch("/api/na/stock")
        .then((r) => r.json())
        .then((d) => setStockItems(d?.items ?? []))
        .catch(() => {});
    }
  }, [showAdd]);

  const sellingNum = Number(form.selling_price || 0);
  const fineNum = Number(form.fine || 0);
  const discountNum = Number(form.discount || 0);
  const dpNum = Number(form.down_payment || 0);
  const instCount = Math.max(1, Number(form.number_of_installments || 6));
  const finalSelling = Math.max(0, sellingNum + fineNum);
  const remainingAfterDp = Math.max(0, finalSelling - dpNum - discountNum);
  const avgInstallment = remainingAfterDp / instCount;
  const estProfit = sellingNum - Number(form.market_price || 0) - discountNum;

  const handleSelectStock = (invId: string) => {
    const item = stockItems.find((s) => s.id === invId);
    if (item) {
      const fullName = [item.brand, item.model, item.ram, item.storage]
        .filter(Boolean)
        .join(" ");
      setForm((f) => ({
        ...f,
        inventory_id: invId,
        product_name: fullName,
        market_price: String(item.price),
      }));
    } else {
      setForm((f) => ({ ...f, inventory_id: "" }));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/na/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          inventory_id: form.inventory_id || null,
          monthly_installment: form.monthly_installment
            ? Number(form.monthly_installment)
            : Math.round(avgInstallment),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Could not create customer.");
      toast(
        `Customer ${data.result.customer_code} registered successfully!`,
        "success"
      );
      setShowAdd(false);
      setForm({
        ...form,
        full_name: "",
        contact_raw: "",
        guarantor_1: "",
        guarantor_2: "",
        remarks: "",
        inventory_id: "",
        imei_last_4: "",
        product_name: "",
        market_price: "",
        selling_price: "",
        discount: "0",
        fine: "0",
        monthly_installment: "",
        down_payment: "0",
      });
      loadCustomers();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Create failed", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      const res = await fetch(`/api/na/customers/${confirmDelete.customer_id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Delete failed");
      toast(`Customer ${confirmDelete.customer_code} deleted & audited.`, "success");
      setConfirmDelete(null);
      loadCustomers();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Delete failed", "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
            Customers Data
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Master installment ledger supporting up to 24 monthly installments per customer.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/na/export?type=customers&format=xlsx"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-semibold"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
          </a>
          <a
            href="/api/na/export?type=customers&format=pdf"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-700 hover:bg-slate-800 text-white px-3 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </a>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-semibold shadow-sm"
          >
            <Plus className="h-4 w-4" /> Add Customer
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by Customer ID, name, phone, or product..."
              className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-blue-600 outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="OVERDUE">OVERDUE</option>
              <option value="ON TRACK">ON TRACK</option>
              <option value="PAID">PAID</option>
              <option value="PENDING">PENDING</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="CHECK DATA">CHECK DATA</option>
            </select>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold bg-white"
            >
              <option value="serial_desc">Newest S.No First</option>
              <option value="serial_asc">Oldest S.No First</option>
              <option value="overdue_desc">Highest Overdue</option>
              <option value="remaining_desc">Highest Remaining</option>
              <option value="name_asc">Name A–Z</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#0b192c] text-white text-left text-[11px] uppercase tracking-wider">
                <th className="px-3.5 py-3 font-semibold">S.No</th>
                <th className="px-3.5 py-3 font-semibold">Customer ID</th>
                <th className="px-3.5 py-3 font-semibold">Customer</th>
                <th className="px-3.5 py-3 font-semibold">Item</th>
                <th className="px-3.5 py-3 font-semibold">Due</th>
                <th className="px-3.5 py-3 font-semibold text-right">Final Total</th>
                <th className="px-3.5 py-3 font-semibold text-right">Received</th>
                <th className="px-3.5 py-3 font-semibold text-right">Remaining</th>
                <th className="px-3.5 py-3 font-semibold text-right">Overdue</th>
                <th className="px-3.5 py-3 font-semibold">Status</th>
                <th className="px-3.5 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                    Loading customer records...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-12 text-center text-slate-500">
                    No customer records found. Click <strong>Add Customer</strong> or import your Excel workbook.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.sale_id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-3.5 py-3 font-mono text-xs text-slate-600">
                      {r.serial_number}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-xs font-medium text-blue-700 whitespace-nowrap">
                      {r.customer_code}
                      {r.is_duplicate_code_flagged && (
                        <span className="ml-1 inline-block rounded bg-orange-100 px-1 py-0.5 text-[9px] font-bold text-orange-700">
                          DUP
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="font-semibold text-[#0b192c] text-xs sm:text-sm">
                        {r.full_name}
                      </div>
                      <div className="text-[11px] text-slate-500">{r.contact_raw || "No phone"}</div>
                    </td>
                    <td className="px-3.5 py-3 text-xs text-slate-700 max-w-[170px] truncate">
                      {r.product_name}
                    </td>
                    <td className="px-3.5 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {formatOrdinal(r.due_day)} · {r.number_of_installments}m
                    </td>
                    <td className="px-3.5 py-3 text-right text-xs tabular-nums font-medium">
                      {formatPKR(r.final_selling_amount)}
                    </td>
                    <td className="px-3.5 py-3 text-right text-xs tabular-nums text-emerald-700 font-medium">
                      {formatPKR(r.amount_recovered)}
                    </td>
                    <td className="px-3.5 py-3 text-right text-xs tabular-nums font-semibold text-[#0b192c]">
                      {formatPKR(r.remaining_amount)}
                      {r.overpaid_amount > 0 && (
                        <div className="text-[10px] text-orange-600 font-medium">
                          Overpaid {formatPKR(r.overpaid_amount)}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3 text-right text-xs tabular-nums font-bold text-red-600">
                      {r.overdue_amount > 0 ? formatPKR(r.overdue_amount) : "—"}
                    </td>
                    <td className="px-3.5 py-3">
                      <NaStatusBadge status={r.status} />
                    </td>
                    <td className="px-3.5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          href={`/customers/${r.customer_id}`}
                          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50"
                          title="Open Profile & Payments"
                        >
                          <Eye className="h-4 w-4" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(r)}
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"
                          title="Delete (Admin only)"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 bg-slate-50/50">
          <span>
            Total: <strong>{total}</strong> customers
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1 disabled:opacity-40"
            >
              Prev
            </button>
            <span>
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Add Customer Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
          <div className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl overflow-hidden my-6">
            <div className="bg-[#0b192c] px-6 py-4 text-white flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold">Register New Customer &amp; Installment Plan</h2>
                <p className="text-xs text-blue-200">
                  Unique ID (YYYY-NA-MMM-XXXX) &amp; up to 24-month schedule generated automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="p-1.5 rounded-lg hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 space-y-6 max-h-[78vh] overflow-y-auto">
              {/* Personal Info */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 mb-3">
                  1. Personal Information
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Customer Name *</label>
                    <input
                      required
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Number</label>
                    <input
                      value={form.contact_raw}
                      onChange={(e) => setForm({ ...form, contact_raw: e.target.value })}
                      placeholder="0300-1234567"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Issued By</label>
                    <input
                      value={form.issued_by}
                      onChange={(e) => setForm({ ...form, issued_by: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Guarantor I</label>
                    <input
                      value={form.guarantor_1}
                      onChange={(e) => setForm({ ...form, guarantor_1: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Guarantor II</label>
                    <input
                      value={form.guarantor_2}
                      onChange={(e) => setForm({ ...form, guarantor_2: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Cheque Taken</label>
                      <select
                        value={form.cheque_taken}
                        onChange={(e) => setForm({ ...form, cheque_taken: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white"
                      >
                        <option>No</option>
                        <option>Yes</option>
                        <option>Returned</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Box Taken</label>
                      <select
                        value={form.box_taken}
                        onChange={(e) => setForm({ ...form, box_taken: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white"
                      >
                        <option>No</option>
                        <option>Yes</option>
                        <option>Returned</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Product Info */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 mb-3">
                  2. Product Information
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Pick from Stock (auto-deduct)</label>
                    <select
                      value={form.inventory_id}
                      onChange={(e) => handleSelectStock(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white"
                    >
                      <option value="">— Manual Product Entry —</option>
                      {stockItems
                        .filter((s) => s.quantity > 0)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.brand} {s.model} {s.ram}/{s.storage} (Qty: {s.quantity})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Product Name *</label>
                    <input
                      required
                      value={form.product_name}
                      onChange={(e) => setForm({ ...form, product_name: e.target.value })}
                      placeholder="Samsung A16 8/256GB"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">IMEI (Last 4)</label>
                      <input
                        maxLength={4}
                        value={form.imei_last_4}
                        onChange={(e) => setForm({ ...form, imei_last_4: e.target.value })}
                        placeholder="5598"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Delivery</label>
                      <select
                        value={form.delivery_status}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            delivery_status: e.target.value as "pending" | "delivered" | "cancelled",
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white"
                      >
                        <option value="delivered">Delivered</option>
                        <option value="pending">Pending</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Purchase Date *</label>
                    <input
                      required
                      type="date"
                      value={form.purchase_date}
                      onChange={(e) => setForm({ ...form, purchase_date: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Market Price (Cost)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={form.market_price}
                      onChange={(e) => setForm({ ...form, market_price: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Selling Price *</label>
                    <input
                      required
                      type="number"
                      min="0"
                      step="any"
                      value={form.selling_price}
                      onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
              </div>

              {/* Installment Info */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 mb-3">
                  3. Installment Plan (1–24 Months)
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Down Payment</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={form.down_payment}
                      onChange={(e) => setForm({ ...form, down_payment: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Installments</label>
                    <input
                      type="number"
                      min="1"
                      max="24"
                      value={form.number_of_installments}
                      onChange={(e) =>
                        setForm({ ...form, number_of_installments: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Due Day (1–31)</label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={form.due_day}
                      onChange={(e) => setForm({ ...form, due_day: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Starting Month</label>
                    <select
                      value={form.starting_month}
                      onChange={(e) => setForm({ ...form, starting_month: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white"
                    >
                      {MONTH_NAMES.map((m, idx) => (
                        <option key={m} value={idx + 1}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Discount</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={form.discount}
                      onChange={(e) => setForm({ ...form, discount: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Fine / Adj.</label>
                    <input
                      type="number"
                      step="any"
                      value={form.fine}
                      onChange={(e) => setForm({ ...form, fine: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Monthly Installment</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder={String(Math.round(avgInstallment))}
                      value={form.monthly_installment}
                      onChange={(e) => setForm({ ...form, monthly_installment: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">DP Method</label>
                    <select
                      value={form.down_payment_method}
                      onChange={(e) => setForm({ ...form, down_payment_method: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white"
                    >
                      <option value="cash">Cash</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="jazzcash">JazzCash</option>
                      <option value="easypaisa">EasyPaisa</option>
                      <option value="card">Card</option>
                    </select>
                  </div>
                </div>
                <div className="mt-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
                  <input
                    value={form.remarks}
                    onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Live Calculation Summary */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">Final Selling</span>
                  <div className="font-bold text-[#0b192c] text-sm">{formatPKR(finalSelling)}</div>
                </div>
                <div>
                  <span className="text-slate-500">Remaining after DP</span>
                  <div className="font-bold text-blue-700 text-sm">{formatPKR(remainingAfterDp)}</div>
                </div>
                <div>
                  <span className="text-slate-500">Avg. Installment</span>
                  <div className="font-bold text-[#0b192c] text-sm">{formatPKR(Math.round(avgInstallment))}</div>
                </div>
                <div>
                  <span className="text-slate-500">Est. Gross Profit</span>
                  <div className={`font-bold text-sm ${estProfit >= 0 ? "text-emerald-700" : "text-red-600"}`}>
                    {formatPKR(estProfit)}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {submitting ? "Saving..." : "Save Customer & Generate Schedule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-[#0b192c]">Delete Customer Record?</h3>
            <p className="text-sm text-slate-600">
              Are you sure you want to delete <strong>{confirmDelete.full_name}</strong> ({confirmDelete.customer_code})? This soft-deletes the record and writes a permanent audit log entry. Admin role required.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 text-xs font-semibold"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CustomersPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading customers...</div>}>
      <CustomersDataInner />
    </Suspense>
  );
}
