"use client";

import React from "react";
import type { CustomerStatus, StockAvailability } from "@/lib/na/types";

const STATUS_STYLES: Record<CustomerStatus, string> = {
  PAID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  "ON TRACK": "bg-blue-50 text-blue-700 border-blue-200",
  OVERDUE: "bg-red-50 text-red-700 border-red-200",
  PENDING: "bg-orange-50 text-orange-700 border-orange-200",
  CANCELLED: "bg-slate-100 text-slate-600 border-slate-300",
  "CHECK DATA": "bg-amber-50 text-amber-800 border-amber-300",
};

const DOT_STYLES: Record<CustomerStatus, string> = {
  PAID: "bg-emerald-500",
  "ON TRACK": "bg-blue-500",
  OVERDUE: "bg-red-500",
  PENDING: "bg-orange-500",
  CANCELLED: "bg-slate-400",
  "CHECK DATA": "bg-amber-500",
};

export function NaStatusBadge({ status }: { status: CustomerStatus | string }) {
  const key = (status?.toUpperCase() as CustomerStatus) || "CHECK DATA";
  const cls = STATUS_STYLES[key] ?? "bg-slate-100 text-slate-700 border-slate-200";
  const dot = DOT_STYLES[key] ?? "bg-slate-400";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap ${cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {key}
    </span>
  );
}

export function StockStatusBadge({ availability }: { availability: StockAvailability | string }) {
  const cls =
    availability === "In Stock"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : availability === "Low Stock"
        ? "bg-orange-50 text-orange-700 border-orange-200"
        : "bg-red-50 text-red-700 border-red-200";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cls}`}
    >
      {availability}
    </span>
  );
}
