"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  CreditCard,
  LayoutDashboard,
  MessageCircle,
  Package,
  Receipt,
  Search,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  Wallet,
} from "lucide-react";
import { formatNumber, formatPKR } from "@/lib/na/calculations";

interface OverviewKpis {
  totalCustomers: number;
  overdueCustomers: number;
  onTrackCustomers: number;
  completedCustomers: number;
  pendingCustomers: number;
  cancelledCustomers: number;
  checkDataCustomers: number;
  totalOutstanding: number;
  totalOverdueAmount: number;
  itemsInStock: number;
  totalProducts: number;
  lowStockProducts: number;
  outOfStockProducts: number;
  totalStockValue: number;
  totalInstallmentCollections: number;
  totalGrossProfit: number;
  totalBusinessExpenses: number;
  netProfit: number;
}

const MODULE_CARDS = [
  {
    href: "/dashboard",
    title: "Installment Dashboard",
    desc: "Monitor overdue accounts, due dates, filters & exports",
    icon: LayoutDashboard,
    color: "bg-blue-50 text-blue-700",
  },
  {
    href: "/reminders",
    title: "WhatsApp Reminders",
    desc: "Send editable payment reminders directly on WhatsApp",
    icon: MessageCircle,
    color: "bg-emerald-50 text-emerald-700",
  },
  {
    href: "/customers",
    title: "Customers Data",
    desc: "Register customers, 24-month schedules & record payments",
    icon: Users,
    color: "bg-indigo-50 text-indigo-700",
  },
  {
    href: "/completed",
    title: "Complete Installments",
    desc: "Auto-tracked fully paid customers & reports",
    icon: CheckCircle2,
    color: "bg-emerald-50 text-emerald-700",
  },
  {
    href: "/search",
    title: "Customer Search",
    desc: "Lookup by Customer ID & print official statements",
    icon: Search,
    color: "bg-sky-50 text-sky-700",
  },
  {
    href: "/statement",
    title: "Financial Statement",
    desc: "Yearly 2025–2032 profit, expenses & interactive charts",
    icon: BarChart3,
    color: "bg-blue-50 text-blue-700",
  },
  {
    href: "/expenses",
    title: "Shop Expenses",
    desc: "Monthly Jan–Dec expense tracking & categories",
    icon: Receipt,
    color: "bg-orange-50 text-orange-700",
  },
  {
    href: "/stock",
    title: "Stock Inventory",
    desc: "Manage phones, quantities, pricing & low stock alerts",
    icon: Package,
    color: "bg-slate-100 text-slate-700",
  },
  {
    href: "/import",
    title: "Excel Data Migration",
    desc: "Import NA_SHEET_2027_updated.xlsx with validation",
    icon: Upload,
    color: "bg-navy-50 bg-blue-50 text-[#0b192c]",
  },
];

export default function HomePage() {
  const [kpis, setKpis] = useState<OverviewKpis | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/na/overview")
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data?.error || "Failed to load overview");
        setKpis(data.kpis);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  const cards = [
    {
      label: "Total Customers",
      value: kpis ? formatNumber(kpis.totalCustomers) : "—",
      sub: kpis ? `${kpis.onTrackCustomers} on track · ${kpis.pendingCustomers} pending` : "",
      icon: Users,
      tone: "text-[#0b192c] bg-slate-100",
    },
    {
      label: "Overdue Customers",
      value: kpis ? formatNumber(kpis.overdueCustomers) : "—",
      sub: "Require follow-up",
      icon: AlertTriangle,
      tone: "text-red-700 bg-red-50",
      valueCls: "text-red-600",
    },
    {
      label: "Completed Customers",
      value: kpis ? formatNumber(kpis.completedCustomers) : "—",
      sub: "Fully paid accounts",
      icon: CheckCircle2,
      tone: "text-emerald-700 bg-emerald-50",
      valueCls: "text-emerald-700",
    },
    {
      label: "Total Outstanding",
      value: kpis ? formatPKR(kpis.totalOutstanding) : "—",
      sub: "Remaining receivables",
      icon: Wallet,
      tone: "text-blue-700 bg-blue-50",
      valueCls: "text-blue-700",
    },
    {
      label: "Total Overdue Amount",
      value: kpis ? formatPKR(kpis.totalOverdueAmount) : "—",
      sub: "Past-due installments",
      icon: AlertTriangle,
      tone: "text-red-700 bg-red-50",
      valueCls: "text-red-600",
    },
    {
      label: "Items in Stock",
      value: kpis ? formatNumber(kpis.itemsInStock) : "—",
      sub: kpis ? `${kpis.totalProducts} products · ${kpis.lowStockProducts} low` : "",
      icon: Package,
      tone: "text-slate-700 bg-slate-100",
    },
    {
      label: "Total Stock Value",
      value: kpis ? formatPKR(kpis.totalStockValue) : "—",
      sub: "Current inventory valuation",
      icon: CreditCard,
      tone: "text-indigo-700 bg-indigo-50",
    },
    {
      label: "Total Collections",
      value: kpis ? formatPKR(kpis.totalInstallmentCollections) : "—",
      sub: "Down payments + installments",
      icon: TrendingUp,
      tone: "text-emerald-700 bg-emerald-50",
      valueCls: "text-emerald-700",
    },
    {
      label: "Total Business Expenses",
      value: kpis ? formatPKR(kpis.totalBusinessExpenses) : "—",
      sub: "Recorded shop expenses",
      icon: TrendingDown,
      tone: "text-orange-700 bg-orange-50",
      valueCls: "text-orange-600",
    },
    {
      label: "Net Profit",
      value: kpis ? formatPKR(kpis.netProfit) : "—",
      sub: kpis ? `Gross Profit: ${formatPKR(kpis.totalGrossProfit)}` : "",
      icon: BarChart3,
      tone: kpis && kpis.netProfit >= 0 ? "text-emerald-700 bg-emerald-50" : "text-red-700 bg-red-50",
      valueCls: kpis && kpis.netProfit >= 0 ? "text-emerald-700" : "text-red-600",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0b192c] via-[#102a49] to-[#1d4ed8] text-white p-6 sm:p-8 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <span className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold tracking-wide uppercase mb-2">
              NA Electronics · Starting 1 January 2025
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Installment Management ERP
            </h1>
            <p className="text-sm text-blue-100 mt-1 max-w-2xl">
              Live database command center for customer installments, overdue collections, WhatsApp reminders, inventory, expenses, and yearly profitability.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/customers?new=1"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white text-[#0b192c] hover:bg-blue-50 px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors"
            >
              + New Customer
            </Link>
            <Link
              href="/import"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white px-4 py-2.5 text-sm font-semibold border border-white/20 transition-colors"
            >
              <Upload className="h-4 w-4" /> Import Excel
            </Link>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {!loading && kpis && kpis.totalCustomers === 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0b192c]">
              Ready to import your existing Excel workbook?
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Upload <strong>NA_SHEET_2027_updated.xlsx</strong> to validate and migrate all 804 customers, payment histories, and 2025–2026 expenses into Supabase.
            </p>
          </div>
          <Link
            href="/import"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-semibold shrink-0"
          >
            Go to Excel Import <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* 10 KPI Summary Cards */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-[#0b192c] uppercase tracking-wider">
            Live Business Snapshot
          </h2>
          {loading && <span className="text-xs text-slate-500">Loading live metrics...</span>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
          {cards.map(({ label, value, sub, icon: Icon, tone, valueCls }) => (
            <div
              key={label}
              className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs hover:shadow-md transition-shadow"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 leading-tight">
                  {label}
                </span>
                <div className={`p-2 rounded-lg shrink-0 ${tone}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div
                className={`mt-2.5 text-lg sm:text-xl font-bold tracking-tight tabular-nums ${
                  valueCls || "text-[#0b192c]"
                }`}
              >
                {loading ? (
                  <div className="h-6 w-24 rounded bg-slate-100 animate-pulse" />
                ) : (
                  value
                )}
              </div>
              {sub && (
                <div className="mt-1 text-[11px] text-slate-500 truncate">{sub}</div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Navigation Cards to All 9 Modules + Migration */}
      <section>
        <h2 className="text-sm font-bold text-[#0b192c] uppercase tracking-wider mb-3">
          ERP Modules
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {MODULE_CARDS.map(({ href, title, desc, icon: Icon, color }) => (
            <Link
              key={href}
              href={href}
              className="group rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs hover:border-blue-300 hover:shadow-md transition-all flex items-start gap-4"
            >
              <div className={`p-3 rounded-xl shrink-0 ${color}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#0b192c] group-hover:text-blue-700 transition-colors">
                    {title}
                  </h3>
                  <ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">{desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
