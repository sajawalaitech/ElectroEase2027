import type {
  ContractStatus,
  PaymentStatus,
  PaymentType,
  ScheduleStatus,
} from "@/lib/types/installment";

const STYLE_MAP: Record<string, string> = {
  active: "bg-sky-50 text-sky-700 border-sky-200",
  pending: "bg-slate-100 text-slate-700 border-slate-200",
  partial: "bg-amber-50 text-amber-700 border-amber-200",
  paid: "bg-emerald-50 text-emerald-700 border-emerald-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  settled: "bg-teal-50 text-teal-800 border-teal-200",
  overdue: "bg-rose-50 text-rose-700 border-rose-200",
  cancelled: "bg-slate-200 text-slate-700 border-slate-300",
  confirmed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  reversed: "bg-rose-50 text-rose-700 border-rose-200",
  down_payment: "bg-indigo-50 text-indigo-700 border-indigo-200",
  installment: "bg-sky-50 text-sky-700 border-sky-200",
  advance: "bg-teal-50 text-teal-800 border-teal-200",
  early_settlement: "bg-emerald-50 text-emerald-800 border-emerald-200",
  reversal: "bg-rose-50 text-rose-700 border-rose-200",
  refund: "bg-orange-50 text-orange-700 border-orange-200",
};

export function StatusBadge({
  status,
}: {
  status: ContractStatus | ScheduleStatus | PaymentStatus | PaymentType | string;
}) {
  const cls =
    STYLE_MAP[status] ?? "bg-slate-100 text-slate-700 border-slate-200";
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border uppercase tracking-wide whitespace-nowrap ${cls}`}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}
