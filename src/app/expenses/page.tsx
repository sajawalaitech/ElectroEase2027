"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  Edit3,
  FileSpreadsheet,
  FolderPlus,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useToast } from "@/components/Toast";
import {
  MONTH_NAMES,
  MONTH_SHORT,
  YEARS_SUPPORTED,
  formatPKR,
} from "@/lib/na/calculations";
import type { ExpenseCategory, ExpenseRow } from "@/lib/na/types";

export default function ExpensesPage() {
  const { toast } = useToast();
  const [year, setYear] = useState<number>(2026);
  const [monthFilter, setMonthFilter] = useState<number>(0);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [showAdd, setShowAdd] = useState(false);
  const [showCatModal, setShowCatModal] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [editingEntry, setEditingEntry] = useState<ExpenseRow | null>(null);
  const [form, setForm] = useState({
    category_id: "",
    year: String(year),
    month: "1",
    amount: "",
    remarks: "",
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/na/expenses?year=${year}${monthFilter > 0 ? `&month=${monthFilter}` : ""}`
      );
      const data = await res.json();
      setCategories(data?.categories ?? []);
      setExpenses(data?.expenses ?? []);
      if (!form.category_id && data?.categories?.length) {
        setForm((f) => ({ ...f, category_id: data.categories[0].id }));
      }
    } finally {
      setLoading(false);
    }
  }, [year, monthFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Matrix: category_id -> month (1..12) -> total
  const matrix = useMemo(() => {
    const map = new Map<string, number[]>();
    const remarksMap = new Map<string, string[]>();
    for (const c of categories) {
      map.set(c.id, Array(12).fill(0));
      remarksMap.set(c.id, []);
    }
    for (const e of expenses) {
      const arr = map.get(e.category_id) || Array(12).fill(0);
      arr[e.month - 1] += Number(e.amount);
      map.set(e.category_id, arr);
      if (e.remarks) {
        const rs = remarksMap.get(e.category_id) || [];
        if (!rs.includes(e.remarks)) rs.push(e.remarks);
        remarksMap.set(e.category_id, rs);
      }
    }
    return { map, remarksMap };
  }, [categories, expenses]);

  const monthTotals = useMemo(() => {
    const totals = Array(12).fill(0);
    for (const e of expenses) {
      totals[e.month - 1] += Number(e.amount);
    }
    return totals;
  }, [expenses]);

  const yearTotal = useMemo(
    () => expenses.reduce((s, e) => s + Number(e.amount), 0),
    [expenses]
  );

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const method = editingEntry ? "PATCH" : "POST";
      const payload = editingEntry
        ? {
            id: editingEntry.id,
            category_id: form.category_id,
            year: Number(form.year),
            month: Number(form.month),
            amount: Number(form.amount),
            remarks: form.remarks,
          }
        : {
            category_id: form.category_id,
            year: Number(form.year),
            month: Number(form.month),
            amount: Number(form.amount),
            remarks: form.remarks,
          };
      const res = await fetch("/api/na/expenses", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to save expense");
      toast(editingEntry ? "Expense updated." : "Expense added & statement updated.", "success");
      setShowAdd(false);
      setEditingEntry(null);
      setForm({ ...form, amount: "", remarks: "" });
      loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    }
  };

  const handleDeleteExpense = async (id: string) => {
    if (!window.confirm("Delete this expense entry? (Admin only)")) return;
    const res = await fetch(`/api/na/expenses?id=${id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast(d?.error || "Delete failed", "error");
      return;
    }
    toast("Expense deleted.", "success");
    loadData();
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const res = await fetch("/api/na/expense-categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newCatName.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data?.error || "Could not add category", "error");
      return;
    }
    toast(`Category "${newCatName.trim()}" added.`, "success");
    setNewCatName("");
    loadData();
  };

  const handleRenameCategory = async (cat: ExpenseCategory) => {
    const next = window.prompt("Rename expense category:", cat.name);
    if (!next || next.trim() === cat.name) return;
    const res = await fetch("/api/na/expense-categories", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: cat.id, name: next.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data?.error || "Rename failed", "error");
      return;
    }
    toast("Category renamed.", "success");
    loadData();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
            Shop Expenses — {year}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Monthly Jan–Dec expense tracking. Updates Yearly Financial Statement automatically.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowCatModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <FolderPlus className="h-3.5 w-3.5" /> Categories
          </button>
          <a
            href={`/api/na/export?type=expenses&format=xlsx&year=${year}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-semibold"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
          </a>
          <a
            href={`/api/na/export?type=expenses&format=pdf&year=${year}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-700 hover:bg-slate-800 text-white px-3 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </a>
          <button
            type="button"
            onClick={() => {
              setEditingEntry(null);
              setForm({
                category_id: categories[0]?.id || "",
                year: String(year),
                month: monthFilter > 0 ? String(monthFilter) : "1",
                amount: "",
                remarks: "",
              });
              setShowAdd(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" /> Add Expense
          </button>
        </div>
      </div>

      {/* Filters + Total */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 p-4">
        <div className="flex flex-wrap gap-2">
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
          >
            {YEARS_SUPPORTED.map((y) => (
              <option key={y} value={y}>
                Year {y}
              </option>
            ))}
          </select>
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(Number(e.target.value))}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
          >
            <option value={0}>All Months (Jan–Dec)</option>
            {MONTH_NAMES.map((m, idx) => (
              <option key={m} value={idx + 1}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div className="text-right">
          <span className="text-xs text-slate-500 mr-2">
            {monthFilter > 0 ? `${MONTH_NAMES[monthFilter - 1]} ${year}` : `TOTAL ${year}`}:
          </span>
          <span className="text-lg font-bold text-orange-600 tabular-nums">
            {formatPKR(yearTotal)}
          </span>
        </div>
      </div>

      {/* Monthly Matrix */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#0b192c] text-white text-left uppercase">
                <th className="px-3.5 py-3 font-semibold sticky left-0 bg-[#0b192c]">Category</th>
                {MONTH_SHORT.map((m) => (
                  <th key={m} className="px-2.5 py-3 font-semibold text-right whitespace-nowrap">
                    {m}
                  </th>
                ))}
                <th className="px-3.5 py-3 font-semibold text-right">Year Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={14} className="px-4 py-8 text-center text-slate-500">
                    Loading expenses...
                  </td>
                </tr>
              ) : (
                categories.map((cat) => {
                  const arr = matrix.map.get(cat.id) || Array(12).fill(0);
                  const rowSum = arr.reduce((s, n) => s + n, 0);
                  return (
                    <tr key={cat.id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5 font-semibold text-[#0b192c] whitespace-nowrap sticky left-0 bg-white">
                        {cat.name}
                      </td>
                      {arr.map((val, idx) => (
                        <td
                          key={idx}
                          className={`px-2.5 py-2.5 text-right tabular-nums whitespace-nowrap ${
                            val > 0 ? "text-slate-800 font-medium" : "text-slate-300"
                          }`}
                        >
                          {val > 0 ? val.toLocaleString("en-PK") : "—"}
                        </td>
                      ))}
                      <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-[#0b192c] bg-slate-50/70">
                        {rowSum.toLocaleString("en-PK")}
                      </td>
                    </tr>
                  );
                })
              )}
              <tr className="bg-orange-50/80 font-bold text-[#0b192c] border-t-2 border-orange-200">
                <td className="px-3.5 py-3 sticky left-0 bg-orange-50/80">TOTAL {year}</td>
                {monthTotals.map((t, idx) => (
                  <td key={idx} className="px-2.5 py-3 text-right tabular-nums">
                    {t > 0 ? t.toLocaleString("en-PK") : "0"}
                  </td>
                ))}
                <td className="px-3.5 py-3 text-right tabular-nums text-orange-700">
                  {yearTotal.toLocaleString("en-PK")}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Individual Expense Entries (Editable/Deletable) */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3 bg-[#0b192c] text-white text-xs font-bold uppercase tracking-wider">
          Expense Entries ({expenses.length})
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-500">
                <th className="px-4 py-2.5">Month</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5">Remarks</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.map((e) => {
                const catName =
                  categories.find((c) => c.id === e.category_id)?.name || "Other";
                return (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {MONTH_NAMES[e.month - 1]} {e.year}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-[#0b192c]">{catName}</td>
                    <td className="px-4 py-2.5 text-right font-bold tabular-nums text-orange-600">
                      {formatPKR(e.amount)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 max-w-xs truncate">
                      {e.remarks || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEntry(e);
                          setForm({
                            category_id: e.category_id,
                            year: String(e.year),
                            month: String(e.month),
                            amount: String(e.amount),
                            remarks: e.remarks || "",
                          });
                          setShowAdd(true);
                        }}
                        className="p-1 text-blue-600 hover:bg-blue-50 rounded mr-1"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(e.id)}
                        className="p-1 text-red-500 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {expenses.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    No expense entries recorded for {year}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Expense Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="bg-[#0b192c] px-5 py-4 text-white flex justify-between items-center">
              <h3 className="text-sm font-bold">{editingEntry ? "Edit Expense" : "Add Expense"}</h3>
              <button type="button" onClick={() => setShowAdd(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveExpense} className="p-5 space-y-3.5 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category *</label>
                <select
                  required
                  value={form.category_id}
                  onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Year *</label>
                  <select
                    value={form.year}
                    onChange={(e) => setForm({ ...form, year: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white"
                  >
                    {YEARS_SUPPORTED.map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Month *</label>
                  <select
                    value={form.month}
                    onChange={(e) => setForm({ ...form, month: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white"
                  >
                    {MONTH_NAMES.map((m, idx) => (
                      <option key={m} value={idx + 1}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Amount (PKR) *</label>
                <input
                  required
                  type="number"
                  min="0"
                  step="any"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
                <input
                  value={form.remarks}
                  onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="rounded-xl border px-4 py-2 text-xs font-semibold">Cancel</button>
                <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-xs font-semibold">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Categories Modal */}
      {showCatModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="bg-[#0b192c] px-5 py-4 text-white flex justify-between items-center">
              <h3 className="text-sm font-bold">Manage Expense Categories</h3>
              <button type="button" onClick={() => setShowCatModal(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <form onSubmit={handleAddCategory} className="flex gap-2">
                <input
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="New category name..."
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
                <button type="submit" className="rounded-lg bg-blue-600 text-white px-3.5 py-2 text-xs font-semibold">
                  Add
                </button>
              </form>
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                {categories.map((cat) => (
                  <div key={cat.id} className="py-2 flex items-center justify-between text-sm">
                    <span>{cat.name}</span>
                    <button
                      type="button"
                      onClick={() => handleRenameCategory(cat)}
                      className="text-xs text-blue-600 hover:underline font-medium"
                    >
                      Rename
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
