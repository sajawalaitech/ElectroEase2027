import {
  CURRENCY_CODE,
  DEFAULT_DOWN_PAYMENT_PCT,
  SUPPORTED_DURATIONS,
  type CalculatedScheduleItem,
  type InstallmentPlanResult,
  type InstallmentSchedule,
  type SupportedDuration,
} from "@/lib/types/installment";
import {
  formatBpsDecimal,
  formatPaisaDecimal,
  roundDivHalfUp,
  toBasisPoints,
  toPaisa,
} from "@/lib/installment/money";

export interface CalculateInstallmentInput {
  installmentPrice: string | number;
  downPaymentPct?: string | number;
  durationMonths: number;
  startDate?: string; // YYYY-MM-DD
}

export function isSupportedDuration(value: number): value is SupportedDuration {
  return (SUPPORTED_DURATIONS as readonly number[]).includes(value);
}

/**
 * Return today's ISO date string (YYYY-MM-DD) in Pakistan Standard Time (Asia/Karachi).
 */
export function getTodayKarachiISO(): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.APP_TIMEZONE || "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}

/**
 * Validate strict YYYY-MM-DD date string and parse year, month (1-12), day.
 */
function parseIsoDate(dateStr: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    throw new Error(`Invalid ISO date "${dateStr}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Calendar date "${dateStr}" does not exist.`);
  }
  return { year, month, day };
}

/**
 * Add calendar months with end-of-month clamping (matches PostgreSQL make_interval(months => n)).
 * Example: 2026-01-31 + 1 month -> 2026-02-28.
 */
export function addMonthsClamped(baseDateIso: string, monthsToAdd: number): string {
  const { year, month, day } = parseIsoDate(baseDateIso);
  const totalMonths = year * 12 + (month - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  const mm = String(targetMonth).padStart(2, "0");
  const dd = String(clampedDay).padStart(2, "0");
  return `${targetYear}-${mm}-${dd}`;
}

/**
 * Core Installment Engine Calculation (mirrors PostgreSQL calculate_installment_plan exactly).
 *
 * Rules:
 * - Fixed installment selling price (PKR).
 * - Default down payment = 20%.
 * - Supported durations: 3, 6, 9, 12, 18, 24 months.
 * - Down Payment = roundHalfUp(Installment Price * Down Payment %).
 * - Financed Amount = Installment Price - Down Payment.
 * - Regular Monthly Installment = roundHalfUp(Financed Amount / Duration).
 * - Edge-case guard: if regular * (n - 1) >= financed and financed >= n paisa, fall back to floor.
 * - Final Installment = Financed Amount - Regular * (Duration - 1).
 * - Invariant guaranteed: SUM(schedule) === Financed Amount exactly to the paisa.
 */
export function calculateInstallmentPlan(
  input: CalculateInstallmentInput
): InstallmentPlanResult {
  const installmentPricePaisa = toPaisa(input.installmentPrice);
  if (installmentPricePaisa <= 0n) {
    throw new Error("Installment selling price must be greater than PKR 0.00.");
  }

  const dpPctInput = input.downPaymentPct ?? DEFAULT_DOWN_PAYMENT_PCT;
  const downPaymentBps = toBasisPoints(dpPctInput);
  if (downPaymentBps < 0n || downPaymentBps >= 10000n) {
    throw new Error("Down payment percentage must be at least 0% and less than 100%.");
  }

  if (!isSupportedDuration(input.durationMonths)) {
    throw new Error(
      `Unsupported duration: ${input.durationMonths} months. Supported durations are: ${SUPPORTED_DURATIONS.join(", ")}.`
    );
  }

  const startDate = input.startDate ? input.startDate.trim() : getTodayKarachiISO();
  parseIsoDate(startDate);

  // Down Payment = roundHalfUp(price_paisa * pct_bps / 10000)
  const downPaymentPaisa = roundDivHalfUp(
    installmentPricePaisa * downPaymentBps,
    10000n
  );
  const financedPaisa = installmentPricePaisa - downPaymentPaisa;

  if (financedPaisa <= 0n) {
    throw new Error("Financed amount must be greater than PKR 0.00.");
  }

  const n = BigInt(input.durationMonths);
  let regularInstallmentPaisa = roundDivHalfUp(financedPaisa, n);

  // Safeguard for tiny sub-rupee amounts so final installment never goes zero/negative
  if (regularInstallmentPaisa * (n - 1n) >= financedPaisa && financedPaisa >= n) {
    regularInstallmentPaisa = financedPaisa / n;
  }

  const finalInstallmentPaisa = financedPaisa - regularInstallmentPaisa * (n - 1n);
  const roundingAdjustmentPaisa = finalInstallmentPaisa - regularInstallmentPaisa;

  const schedule: CalculatedScheduleItem[] = [];
  let runningTotalPaisa = 0n;

  for (let i = 1; i <= input.durationMonths; i += 1) {
    const isFinal = i === input.durationMonths;
    const duePaisa = isFinal ? finalInstallmentPaisa : regularInstallmentPaisa;
    runningTotalPaisa += duePaisa;
    schedule.push({
      installmentNumber: i,
      dueDate: addMonthsClamped(startDate, i),
      amountDuePaisa: duePaisa,
      amountDue: formatPaisaDecimal(duePaisa),
      isFinalInstallment: isFinal,
    });
  }

  if (runningTotalPaisa !== financedPaisa) {
    throw new Error(
      `Installment schedule reconciliation invariant violated: sum (${runningTotalPaisa}) != financed (${financedPaisa}).`
    );
  }

  const firstDueDate = schedule[0]?.dueDate ?? addMonthsClamped(startDate, 1);
  const maturityDate =
    schedule[schedule.length - 1]?.dueDate ?? addMonthsClamped(startDate, input.durationMonths);

  return {
    currency: CURRENCY_CODE,
    installmentPricePaisa,
    installmentPrice: formatPaisaDecimal(installmentPricePaisa),
    downPaymentPct: formatBpsDecimal(downPaymentBps),
    downPaymentBps,
    downPaymentPaisa,
    downPaymentAmount: formatPaisaDecimal(downPaymentPaisa),
    financedPaisa,
    financedAmount: formatPaisaDecimal(financedPaisa),
    durationMonths: input.durationMonths,
    regularInstallmentPaisa,
    regularInstallmentAmount: formatPaisaDecimal(regularInstallmentPaisa),
    finalInstallmentPaisa,
    finalInstallmentAmount: formatPaisaDecimal(finalInstallmentPaisa),
    roundingAdjustmentPaisa,
    roundingAdjustment: formatPaisaDecimal(roundingAdjustmentPaisa),
    scheduleTotalPaisa: runningTotalPaisa,
    scheduleTotal: formatPaisaDecimal(runningTotalPaisa),
    startDate,
    firstDueDate,
    maturityDate,
    schedule,
  };
}

export interface AllocationPreviewItem {
  scheduleId: string;
  installmentNumber: number;
  dueDate: string;
  previousRemaining: string;
  allocatedAmount: string;
  newRemaining: string;
  newStatus: "paid" | "partial" | "overdue";
}

export interface PaymentAllocationPreview {
  paymentAmount: string;
  allocatedTotal: string;
  unallocatedRemainder: string;
  classification: "installment" | "advance";
  allocations: AllocationPreviewItem[];
}

/**
 * Preview FIFO payment allocation across open schedules (exact mirror of SQL RPC).
 */
export function previewPaymentAllocation(
  schedules: Pick<
    InstallmentSchedule,
    "id" | "installment_number" | "due_date" | "remaining_amount" | "status"
  >[],
  paymentAmountInput: string | number,
  asOfDateIso?: string,
  targetScheduleIds?: string[]
): PaymentAllocationPreview {
  const payDate = asOfDateIso ?? getTodayKarachiISO();
  const paymentPaisa = toPaisa(paymentAmountInput);
  if (paymentPaisa <= 0n) {
    throw new Error("Payment amount must be greater than PKR 0.00.");
  }

  const targetSet = targetScheduleIds?.length ? new Set(targetScheduleIds) : null;
  const openSchedules = schedules
    .filter(
      (s) =>
        (s.status === "pending" || s.status === "partial" || s.status === "overdue") &&
        toPaisa(s.remaining_amount) > 0n
    )
    .sort((a, b) => a.installment_number - b.installment_number);

  const hasDueNow = openSchedules.some(
    (s) => (!targetSet || targetSet.has(s.id)) && s.due_date <= payDate
  );

  let remainingToAllocate = paymentPaisa;
  let allocatedTotal = 0n;
  const allocations: AllocationPreviewItem[] = [];

  for (const sched of openSchedules) {
    if (remainingToAllocate <= 0n) break;
    if (targetSet && !targetSet.has(sched.id)) continue;

    const schedRem = toPaisa(sched.remaining_amount);
    const alloc = remainingToAllocate < schedRem ? remainingToAllocate : schedRem;
    const newRem = schedRem - alloc;
    const newStatus: "paid" | "partial" | "overdue" =
      newRem === 0n ? "paid" : sched.due_date < payDate ? "overdue" : "partial";

    allocations.push({
      scheduleId: sched.id,
      installmentNumber: sched.installment_number,
      dueDate: sched.due_date,
      previousRemaining: formatPaisaDecimal(schedRem),
      allocatedAmount: formatPaisaDecimal(alloc),
      newRemaining: formatPaisaDecimal(newRem),
      newStatus,
    });

    remainingToAllocate -= alloc;
    allocatedTotal += alloc;
  }

  return {
    paymentAmount: formatPaisaDecimal(paymentPaisa),
    allocatedTotal: formatPaisaDecimal(allocatedTotal),
    unallocatedRemainder: formatPaisaDecimal(remainingToAllocate),
    classification: hasDueNow ? "installment" : "advance",
    allocations,
  };
}

export interface EarlySettlementQuote {
  totalRemainingAmount: string;
  openInstallmentCount: number;
  overdueInstallmentCount: number;
  overdueAmount: string;
  futureInstallmentCount: number;
  futureAmount: string;
}

/**
 * Compute exact early settlement payoff figure from open schedule rows.
 */
export function calculateEarlySettlementQuote(
  schedules: Pick<InstallmentSchedule, "remaining_amount" | "status" | "due_date">[],
  asOfDateIso?: string
): EarlySettlementQuote {
  const asOf = asOfDateIso ?? getTodayKarachiISO();
  let totalRem = 0n;
  let openCount = 0;
  let overdueRem = 0n;
  let overdueCount = 0;
  let futureRem = 0n;
  let futureCount = 0;

  for (const s of schedules) {
    if (s.status !== "pending" && s.status !== "partial" && s.status !== "overdue") {
      continue;
    }
    const rem = toPaisa(s.remaining_amount);
    if (rem <= 0n) continue;

    totalRem += rem;
    openCount += 1;

    if (s.status === "overdue" || s.due_date < asOf) {
      overdueRem += rem;
      overdueCount += 1;
    } else {
      futureRem += rem;
      futureCount += 1;
    }
  }

  return {
    totalRemainingAmount: formatPaisaDecimal(totalRem),
    openInstallmentCount: openCount,
    overdueInstallmentCount: overdueCount,
    overdueAmount: formatPaisaDecimal(overdueRem),
    futureInstallmentCount: futureCount,
    futureAmount: formatPaisaDecimal(futureRem),
  };
}
