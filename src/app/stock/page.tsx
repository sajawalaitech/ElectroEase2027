"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Download,
  Edit3,
  FileSpreadsheet,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { StockStatusBadge } from "@/components/NaStatusBadge";
import { useToast } from "@/components/Toast";
import { formatNumber, formatPKR } from "@/lib/na/calculations";
import type { InventoryItem } from "@/lib/na/types";

export default function StockInventoryPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [summary, setSummary] = useState({
    totalUnits: 0,
    stockValue: 0,
    totalProducts: 0,
    lowStock: 0,
    outOfStock: 0,
  });
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState({
    brand: "",
    model: "",
    ram: "",
    storage: "",
    quantity: "1",
    price: "",
    remarks: "",
  });

  const loadStock = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/na/stock?q=${encodeURIComponent(search)}`);
      const data = await res.json();
      setItems(data?.items ?? []);
      if (data?.summary) setSummary(data.summary);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const t = setTimeout(loadStock, 200);
    return () => clearTimeout(t);
  }, [loadStock]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/na/stock", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editing
            ? {
                id: editing.id,
                ...form,
                quantity: Number(form.quantity),
                price: Number(form.price),
              }
            : {
                ...form,
                quantity: Number(form.quantity),
                price: Number(form.price),
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Save failed");
      toast(editing ? "Stock item updated." : "Stock item added.", "success");
      setShowModal(false);
      setEditing(null);
      loadStock();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    }
  };

  const handleDelete = async (item: InventoryItem) => {
    if (!window.confirm(`Delete ${item.brand} ${item.model}? (Admin only)`)) return;
    const res = await fetch(`/api/na/stock?id=${item.id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast(d?.error || "Delete failed", "error");
      return;
    }
    toast("Item removed from inventory.", "success");
    loadStock();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
            Stock Inventory
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Automatically updated when linked products are sold &amp; delivered. Prevents negative stock.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/na/export?type=stock&format=xlsx"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-semibold"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
          </a>
          <a
            href="/api/na/export?type=stock&format=pdf"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-700 hover:bg-slate-800 text-white px-3 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </a>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setForm({
                brand: "",
                model: "",
                ram: "",
                storage: "",
                quantity: "1",
                price: "",
                remarks: "",
              });
              setShowModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" /> Add Stock Item
          </button>
        </div>
      </div>

      {/* 5 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl bg-white border border-slate-200 p-4 border-l-4 border-l-blue-600">
          <div className="text-xs text-slate-500">Total Units</div>
          <div className="text-xl font-bold text-[#0b192c] tabular-nums mt-1">
            {formatNumber(summary.totalUnits)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4 border-l-4 border-l-emerald-500">
          <div className="text-xs text-slate-500">Stock Value</div>
          <div className="text-xl font-bold text-emerald-700 tabular-nums mt-1">
            {formatPKR(summary.stockValue)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4 border-l-4 border-l-indigo-500">
          <div className="text-xs text-slate-500">Total Products</div>
          <div className="text-xl font-bold text-[#0b192c] tabular-nums mt-1">
            {formatNumber(summary.totalProducts)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4 border-l-4 border-l-orange-500">
          <div className="text-xs text-slate-500">Low Stock (1–2)</div>
          <div className="text-xl font-bold text-orange-600 tabular-nums mt-1">
            {formatNumber(summary.lowStock)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4 border-l-4 border-l-red-500">
          <div className="text-xs text-slate-500">Out of Stock (0)</div>
          <div className="text-xl font-bold text-red-600 tabular-nums mt-1">
            {formatNumber(summary.outOfStock)}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100">
          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search brand, model, RAM, storage, or availability..."
              className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-blue-600 outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#0b192c] text-white text-left text-xs uppercase tracking-wider">
                <th className="px-4 py-3 font-semibold">S.No</th>
                <th className="px-4 py-3 font-semibold">Brand</th>
                <th className="px-4 py-3 font-semibold">Model</th>
                <th className="px-4 py-3 font-semibold">RAM</th>
                <th className="px-4 py-3 font-semibold">Storage</th>
                <th className="px-4 py-3 font-semibold text-right">Qty</th>
                <th className="px-4 py-3 font-semibold text-right">Price</th>
                <th className="px-4 py-3 font-semibold text-right">Amount</th>
                <th className="px-4 py-3 font-semibold">Availability</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                    Loading inventory...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-slate-500">
                    <Package className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    No stock items yet. Click <strong>Add Stock Item</strong> to begin tracking inventory.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{item.serial_number}</td>
                    <td className="px-4 py-3 font-semibold text-[#0b192c]">{item.brand}</td>
                    <td className="px-4 py-3 text-slate-700">{item.model}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{item.ram || "—"}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{item.storage || "—"}</td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums">{item.quantity}</td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums">{formatPKR(item.price)}</td>
                    <td className="px-4 py-3 text-right text-xs font-bold tabular-nums text-[#0b192c]">
                      {formatPKR(item.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <StockStatusBadge availability={item.availability} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(item);
                          setForm({
                            brand: item.brand,
                            model: item.model,
                            ram: item.ram || "",
                            storage: item.storage || "",
                            quantity: String(item.quantity),
                            price: String(item.price),
                            remarks: item.remarks || "",
                          });
                          setShowModal(true);
                        }}
                        className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 mr-1"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="bg-[#0b192c] px-5 py-4 text-white flex justify-between items-center">
              <h3 className="text-sm font-bold">{editing ? "Edit Stock Item" : "Add Stock Item"}</h3>
              <button type="button" onClick={() => setShowModal(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Brand *</label>
                  <input required value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="Samsung" className="w-full rounded-lg border px-3 py-2" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Model *</label>
                  <input required value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="Galaxy A16" className="w-full rounded-lg border px-3 py-2" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">RAM</label>
                  <input value={form.ram} onChange={(e) => setForm({ ...form, ram: e.target.value })} placeholder="8GB" className="w-full rounded-lg border px-3 py-2" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Storage</label>
                  <input value={form.storage} onChange={(e) => setForm({ ...form, storage: e.target.value })} placeholder="256GB" className="w-full rounded-lg border px-3 py-2" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity *</label>
                  <input required type="number" min="0" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Unit Price (PKR) *</label>
                  <input required type="number" min="0" step="any" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 flex justify-between">
                <span>Calculated Amount:</span>
                <strong className="text-[#0b192c]">{formatPKR(Number(form.quantity || 0) * Number(form.price || 0))}</strong>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
                <input value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="rounded-xl border px-4 py-2 text-xs font-semibold">Cancel</button>
                <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-xs font-semibold">Save Item</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
