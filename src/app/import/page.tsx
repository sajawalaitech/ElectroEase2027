"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
  XCircle,
} from "lucide-react";
import { useToast } from "@/components/Toast";
import { formatNumber, formatPKR } from "@/lib/na/calculations";
import type { ExcelImportPreview } from "@/lib/na/types";

export default function ExcelImportPage() {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ExcelImportPreview | null>(null);
  const [alreadyExists, setAlreadyExists] = useState(0);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [commitResult, setCommitResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePreview = async (selectedFile: File) => {
    setFile(selectedFile);
    setError(null);
    setCommitResult(null);
    setLoadingPreview(true);
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      const res = await fetch("/api/na/import/preview", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to parse Excel workbook.");
      setPreview(data.preview);
      setAlreadyExists(data.alreadyExistsCount ?? 0);
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : "Preview failed");
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleCommit = async () => {
    if (!file) return;
    setImporting(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("skip_errors", "true");
      const res = await fetch("/api/na/import/commit", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Import failed");
      setCommitResult(data.summary);
      toast("Excel workbook migrated into Supabase PostgreSQL!", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
      toast(err instanceof Error ? err.message : "Import failed", "error");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
          Excel Data Migration
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Upload <strong>NA_SHEET_2027_updated.xlsx</strong> to validate records, inspect anomalies, and migrate historical customers, payments, expenses, and stock into Supabase.
        </p>
      </div>

      {/* Upload Dropzone */}
      <div className="rounded-2xl bg-white border-2 border-dashed border-blue-200 p-8 text-center shadow-xs">
        <FileSpreadsheet className="h-10 w-10 text-blue-600 mx-auto mb-3" />
        <p className="text-sm font-semibold text-[#0b192c]">
          {file ? file.name : "Select NA_SHEET_2027_updated.xlsx"}
        </p>
        <p className="text-xs text-slate-500 mt-1 mb-4">
          Validates Customer IDs, detects duplicate IDs, flags overpayments &amp; invalid amounts before saving. Admin role required.
        </p>
        <label className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 text-xs font-semibold cursor-pointer">
          <Upload className="h-4 w-4" />
          {loadingPreview ? "Parsing Workbook..." : "Choose Excel File (.xlsx)"}
          <input
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handlePreview(f);
            }}
          />
        </label>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700 flex items-start gap-2">
          <XCircle className="h-5 w-5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Commit Success Summary */}
      {commitResult && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-6 space-y-3">
          <div className="flex items-center gap-2 text-emerald-800 font-bold text-base">
            <CheckCircle2 className="h-5 w-5" /> Migration Complete!
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-white rounded-xl p-3 border border-emerald-100">
              <div className="text-slate-500">Customers Imported</div>
              <div className="text-lg font-bold text-[#0b192c]">
                {String(commitResult.customersImported ?? 0)}
              </div>
            </div>
            <div className="bg-white rounded-xl p-3 border border-emerald-100">
              <div className="text-slate-500">Payments Imported</div>
              <div className="text-lg font-bold text-emerald-700">
                {String(commitResult.paymentsImported ?? 0)}
              </div>
            </div>
            <div className="bg-white rounded-xl p-3 border border-emerald-100">
              <div className="text-slate-500">Expenses Imported</div>
              <div className="text-lg font-bold text-orange-600">
                {String(commitResult.expensesImported ?? 0)}
              </div>
            </div>
            <div className="bg-white rounded-xl p-3 border border-emerald-100">
              <div className="text-slate-500">Stock Items</div>
              <div className="text-lg font-bold text-blue-700">
                {String(commitResult.stockImported ?? 0)}
              </div>
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <Link href="/" className="rounded-xl bg-[#0b192c] text-white px-4 py-2 text-xs font-semibold">
              Open Home Dashboard
            </Link>
            <Link href="/statement" className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-semibold">
              Verify Financial Statement
            </Link>
          </div>
        </div>
      )}

      {/* Dry-Run Preview */}
      {preview && !commitResult && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Customers Found</div>
              <div className="text-xl font-bold text-[#0b192c]">
                {formatNumber(preview.summary.totalCustomers)}
              </div>
              {alreadyExists > 0 && (
                <div className="text-[11px] text-orange-600">{alreadyExists} already in DB</div>
              )}
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Payments Found</div>
              <div className="text-xl font-bold text-emerald-700">
                {formatNumber(preview.summary.totalPayments)}
              </div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Gross Profit</div>
              <div className="text-lg font-bold text-blue-700">
                {formatPKR(preview.summary.totalGrossProfit)}
              </div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Expenses Found</div>
              <div className="text-lg font-bold text-orange-600">
                {formatPKR(preview.summary.totalExpensesAmount)}
              </div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Warnings / Errors</div>
              <div className="text-xl font-bold">
                <span className="text-orange-600">{preview.summary.warningCount}</span>
                <span className="text-slate-300 mx-1">/</span>
                <span className="text-red-600">{preview.summary.errorCount}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-xs text-slate-600 space-y-1">
              <div>
                <strong>Totals Check:</strong> Sales {formatPKR(preview.summary.totalSalesAmount)} · Cost {formatPKR(preview.summary.totalMarketCost)} · Recovered {formatPKR(preview.summary.totalRecovered)} · Outstanding {formatPKR(preview.summary.totalOutstanding)}
              </div>
              <div>
                <strong>Status Counts:</strong>{" "}
                {Object.entries(preview.summary.statusCounts)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(" · ")}
              </div>
            </div>
            <button
              type="button"
              disabled={importing}
              onClick={handleCommit}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-5 py-2.5 text-sm font-bold shadow-sm shrink-0"
            >
              {importing ? "Migrating to Supabase..." : "Confirm & Import Data"}
            </button>
          </div>

          {/* Issues List */}
          {preview.issues.length > 0 && (
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
              <div className="px-5 py-3 bg-[#0b192c] text-white text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-orange-400" />
                Validation Warnings &amp; Errors ({preview.issues.length})
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
                {preview.issues.map((issue, i) => (
                  <div key={i} className="px-5 py-2.5 flex items-start gap-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                        issue.severity === "error"
                          ? "bg-red-100 text-red-700"
                          : "bg-orange-100 text-orange-800"
                      }`}
                    >
                      {issue.severity}
                    </span>
                    <span className="font-mono text-slate-400 shrink-0">
                      R{issue.row}
                    </span>
                    <span className="font-semibold text-[#0b192c] shrink-0">
                      {issue.field}:
                    </span>
                    <span className="text-slate-600">{issue.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
