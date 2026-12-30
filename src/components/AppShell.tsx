"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Package,
  Receipt,
  Search,
  Settings,
  Shield,
  Upload,
  Users,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { NaUserProfile } from "@/lib/na/types";

interface NavSection {
  title: string;
  items: Array<{
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }>;
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: "Core ERP",
    items: [
      { href: "/", label: "Home", icon: Home },
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/reminders", label: "Reminders", icon: MessageCircle },
      { href: "/customers", label: "Customers Data", icon: Users },
      { href: "/completed", label: "Complete Installments", icon: CheckCircle2 },
      { href: "/search", label: "Customer Search", icon: Search },
    ],
  },
  {
    title: "Finance & Stock",
    items: [
      { href: "/statement", label: "Financial Statement", icon: BarChart3 },
      { href: "/expenses", label: "Expenses", icon: Receipt },
      { href: "/stock", label: "Stock Inventory", icon: Package },
    ],
  },
  {
    title: "Tools & Admin",
    items: [
      { href: "/calculator", label: "Installment Calculator", icon: Calculator },
      { href: "/import", label: "Excel Import", icon: Upload, adminOnly: true },
      { href: "/reconciliation", label: "Reconciliation", icon: FileSpreadsheet },
      { href: "/settings", label: "Settings & Users", icon: Settings, adminOnly: true },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profile, setProfile] = useState<NaUserProfile | null>(null);
  const [dbOnline, setDbOnline] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setDbOnline(Boolean(d?.databaseConfigured)))
      .catch(() => setDbOnline(false));

    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => setProfile(d?.profile ?? null))
      .catch(() => setProfile(null));
  }, [pathname]);

  if (pathname === "/login") {
    return <div className="min-h-screen bg-[#0b192c]">{children}</div>;
  }

  const handleSignOut = async () => {
    try {
      const sb = getSupabaseBrowserClient();
      await sb.auth.signOut();
    } catch {
      // ignore
    }
    router.push("/login");
    router.refresh();
  };

  const renderNavLinks = (closeOnClick = false) => (
    <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
      {NAV_SECTIONS.map((section) => {
        const visibleItems = section.items.filter(
          (i) => !i.adminOnly || !profile || profile.role === "admin"
        );
        if (visibleItems.length === 0) return null;
        return (
          <div key={section.title}>
            <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
              {section.title}
            </div>
            <div className="space-y-0.5">
              {visibleItems.map(({ href, label, icon: Icon }) => {
                const active =
                  href === "/"
                    ? pathname === "/"
                    : pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => closeOnClick && setMobileOpen(false)}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-all ${
                      active
                        ? "bg-blue-600 text-white shadow-sm shadow-blue-900/40"
                        : "text-slate-300 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f1f5f9]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0b192c] text-white border-r border-slate-800 no-print">
        <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-inner">
            <Zap className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="font-bold tracking-tight text-sm leading-tight truncate">
              NA Electronics
            </div>
            <div className="text-[11px] text-blue-300/90 leading-tight">
              Installment ERP · PKR
            </div>
          </div>
        </div>

        {renderNavLinks(false)}

        <div className="p-3.5 border-t border-white/10 space-y-2.5 bg-[#081322]">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <span
                className={`h-2 w-2 rounded-full ${
                  dbOnline === null
                    ? "bg-slate-400"
                    : dbOnline
                      ? "bg-emerald-400"
                      : "bg-orange-400"
                }`}
              />
              <span>{dbOnline ? "Database Live" : dbOnline === false ? "DB Offline" : "Checking..."}</span>
            </div>
            {profile && (
              <span className="inline-flex items-center gap-1 rounded bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-blue-200">
                <Shield className="h-2.5 w-2.5" />
                {profile.role}
              </span>
            )}
          </div>
          {profile ? (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2.5 py-2">
              <div className="min-w-0">
                <div className="text-xs font-medium text-white truncate">
                  {profile.full_name}
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  {profile.email}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                title="Sign out"
                className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="block text-center text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 py-1.5 transition-colors"
            >
              Sign In
            </Link>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-[#0b192c] text-white flex flex-col z-10 shadow-2xl">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-blue-600 flex items-center justify-center">
                  <Zap className="h-4 w-4 text-white" />
                </div>
                <span className="font-bold text-sm">NA Electronics ERP</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-1 text-slate-300 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(true)}
            {profile && (
              <div className="p-4 border-t border-white/10 flex items-center justify-between">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{profile.full_name}</div>
                  <div className="text-[11px] text-slate-400 uppercase">{profile.role}</div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex items-center gap-1 text-xs text-slate-300 hover:text-white bg-white/10 px-2.5 py-1.5 rounded-lg"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign Out
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Mobile Top Bar */}
        <header className="lg:hidden sticky top-0 z-30 bg-[#0b192c] text-white px-4 py-3 flex items-center justify-between shadow-sm no-print">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="p-1.5 rounded-lg hover:bg-white/10"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-bold text-sm tracking-tight">NA Electronics ERP</span>
          <span className="text-[10px] font-semibold uppercase text-blue-300">
            {profile?.role ?? "PKR"}
          </span>
        </header>

        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
