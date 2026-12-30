"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calculator,
  FilePlus2,
  FileSpreadsheet,
  HandCoins,
  History,
  LayoutDashboard,
  Scale,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/calculator", label: "Calculator", icon: Calculator },
  { href: "/contracts/new", label: "New Contract", icon: FilePlus2 },
  { href: "/contracts", label: "Contracts & Schedules", icon: FileSpreadsheet },
  { href: "/payments/collect", label: "Collect Payment", icon: HandCoins },
  { href: "/payments", label: "Payment History", icon: History },
  { href: "/settlements", label: "Early Settlement", icon: ShieldCheck },
  { href: "/reconciliation", label: "Ledger Reconciliation", icon: Scale },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [dbConfigured, setDbConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((data) => setDbConfigured(Boolean(data?.databaseConfigured)))
      .catch(() => setDbConfigured(false));
  }, []);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#f4f6f8]">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-[#0d3b46] text-white flex flex-col shrink-0 border-b lg:border-b-0 lg:border-r border-teal-900/50">
        <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-teal-500/20 border border-teal-300/30 flex items-center justify-center">
            <Zap className="h-5 w-5 text-teal-200" />
          </div>
          <div>
            <div className="font-semibold tracking-tight text-sm leading-tight">
              ElectroEase ERP
            </div>
            <div className="text-[11px] text-teal-200/80">
              Installment Engine · PKR
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === "/"
                ? pathname === "/"
                : pathname === href ||
                  (href === "/contracts" &&
                    pathname.startsWith("/contracts/") &&
                    pathname !== "/contracts/new");
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? "bg-white/15 text-white shadow-sm"
                    : "text-teal-100/80 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="hidden lg:block p-4 border-t border-white/10 text-xs text-teal-100/80">
          <div className="flex items-center gap-2 mb-1">
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                dbConfigured === null
                  ? "bg-slate-400"
                  : dbConfigured
                    ? "bg-emerald-400"
                    : "bg-amber-400"
              }`}
            />
            <span className="font-medium">
              {dbConfigured === null
                ? "Checking database..."
                : dbConfigured
                  ? "Supabase Connected"
                  : "Database Not Configured"}
            </span>
          </div>
          <p className="text-[11px] text-teal-200/70 leading-relaxed">
            Fixed-price paisa engine · No mock financial data
          </p>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        {dbConfigured === false && (
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Supabase not configured:</strong> Live financial mutations
              require{" "}
              <code className="bg-amber-100 px-1 py-0.5 rounded">
                NEXT_PUBLIC_SUPABASE_URL
              </code>{" "}
              and{" "}
              <code className="bg-amber-100 px-1 py-0.5 rounded">
                SUPABASE_SERVICE_ROLE_KEY
              </code>{" "}
              in <code className="bg-amber-100 px-1 py-0.5 rounded">.env.local</code>{" "}
              plus applied migrations. No dummy data is used. The{" "}
              <Link href="/calculator" className="underline font-medium">
                Installment Calculator
              </Link>{" "}
              runs live using the exact paisa engine.
            </span>
          </div>
        )}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </div>
      </main>
    </div>
  );
}
