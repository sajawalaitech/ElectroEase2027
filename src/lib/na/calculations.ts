import type {
  CustomerStatus,
  DeliveryStatus,
  StockAvailability,
} from "@/lib/na/types";

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const MONTH_SHORT = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

export const DEFAULT_REMINDER_TEMPLATE =
  "Dear [Customer Name], this is a friendly reminder regarding your monthly installment payment of PKR [Amount] for [Product]. Your outstanding amount is PKR [Outstanding]. Kindly make your payment. Thank you, NA Electronics.";

export const YEARS_SUPPORTED = [
  2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032,
] as const;

export const DEFAULT_EXPENSE_CATEGORIES = [
  "Shop Rent",
  "Sajawal Salary",
  "Items Commission",
  "Shop Maintenance",
  "KE Bill",
  "Swiper Charges",
  "Wifi Fee",
  "Water, Print & Other",
  "Profit Distribution",
  "Equipment & Fixtures",
  "Sponsorship",
] as const;

/**
 * Format PKR currency cleanly with commas and optional decimals.
 */
export function formatPKR(value: number | string | null | undefined, decimals = 0): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "PKR 0";
  return `PKR ${num.toLocaleString("en-PK", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatNumber(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "0";
  return num.toLocaleString("en-PK", {
    maximumFractionDigits: 2,
  });
}

export function formatOrdinal(day: number | null | undefined): string {
  if (!day || !Number.isFinite(day)) return "—";
  const d = Math.trunc(day);
  const mod100 = d % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${d}th`;
  switch (d % 10) {
    case 1:
      return `${d}st`;
    case 2:
      return `${d}nd`;
    case 3:
      return `${d}rd`;
    default:
      return `${d}th`;
  }
}

export function parseDueDay(raw: unknown, fallback = 10): number {
  const str = String(raw ?? "").trim();
  const m = str.match(/(\d{1,2})/);
  if (!m) return fallback;
  const n = Number(m[1]);
  if (n >= 1 && n <= 31) return n;
  return fallback;
}

export function parseMonthNumber(raw: unknown, fallback = 1): number {
  if (typeof raw === "number" && raw >= 1 && raw <= 12) return Math.trunc(raw);
  const str = String(raw ?? "").trim().toLowerCase().slice(0, 3);
  const idx = MONTH_SHORT.findIndex((m) => m.toLowerCase() === str);
  return idx >= 0 ? idx + 1 : fallback;
}

export function normalizeDeliveryStatus(raw: unknown): DeliveryStatus {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s.startsWith("cancel")) return "cancelled";
  if (s.startsWith("pend")) return "pending";
  return "delivered";
}

/**
 * Generate unique NA Electronics Customer ID format:
 * e.g. 2025-NA-JAN-0624 (or historical 2025-NA-JAN-624)
 */
export function generateCustomerId(
  purchaseDateIso: string,
  serialNumber: number,
  prefix = "NA"
): string {
  const d = new Date(`${purchaseDateIso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = MONTH_SHORT[now.getUTCMonth()];
    return `${y}-${prefix}-${m}-${String(serialNumber).padStart(4, "0")}`;
  }
  const year = d.getUTCFullYear();
  const month = MONTH_SHORT[d.getUTCMonth()];
  return `${year}-${prefix}-${month}-${String(serialNumber).padStart(4, "0")}`;
}

/**
 * Normalize Pakistani phone number to international wa.me digits format: 923XXXXXXXXX.
 * Supports multi-number strings separated by `/`, `,`, or `;` (picks the first valid mobile).
 */
export function normalizePakistanPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const parts = String(raw).split(/[/,;]+/);
  for (const part of parts) {
    const digits = part.replace(/\D/g, "");
    if (!digits) continue;
    if (digits.startsWith("0092") && digits.length >= 14) {
      return digits.slice(2, 14);
    }
    if (digits.startsWith("92") && digits.length === 12) {
      return digits;
    }
    if (digits.startsWith("03") && digits.length === 11) {
      return `92${digits.slice(1)}`;
    }
    if (digits.startsWith("3") && digits.length === 10) {
      return `92${digits}`;
    }
    // Fallback: 10-12 digit number
    if (digits.length >= 10 && digits.length <= 13 && digits.startsWith("0")) {
      const candidate = `92${digits.slice(1)}`;
      if (candidate.length === 12) return candidate;
    }
  }
  return null;
}

/**
 * Generate prefilled WhatsApp message from template & customer data.
 */
export function buildReminderMessage(params: {
  template?: string;
  customerName: string;
  amount: number;
  product: string;
  outstanding: number;
  senderName?: string;
}): string {
  const tpl = params.template?.trim() || DEFAULT_REMINDER_TEMPLATE;
  return tpl
    .replaceAll("[Customer Name]", params.customerName.trim())
    .replaceAll("[Amount]", Math.round(params.amount).toLocaleString("en-PK"))
    .replaceAll("[Product]", params.product.trim() || "your item")
    .replaceAll("[Outstanding]", Math.round(params.outstanding).toLocaleString("en-PK"))
    .replaceAll("[Shop Name]", params.senderName?.trim() || "NA Electronics");
}

export function buildWhatsAppUrl(phoneDigits: string, message: string): string {
  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`;
}

/**
 * Compute cumulative scheduled amount due for first N installments.
 * Supports fixed monthly amount AND tiered specs like '14000*1,10000*5'.
 */
export function calcScheduledDueForN(params: {
  dueCount: number;
  monthlyInstallment: number;
  monthlyInstallmentSpec?: string | null;
  financedAmount: number;
  totalInstallments: number;
}): number {
  const { dueCount, monthlyInstallment, monthlyInstallmentSpec, financedAmount, totalInstallments } =
    params;
  if (dueCount <= 0 || financedAmount <= 0) return 0;

  if (monthlyInstallmentSpec && monthlyInstallmentSpec.includes("*")) {
    const parts = monthlyInstallmentSpec.replace(/\s+/g, "").split(",");
    let rem = dueCount;
    let sum = 0;
    for (const part of parts) {
      if (rem <= 0) break;
      const [amtStr, cntStr] = part.split("*");
      const amt = Number(amtStr);
      const cnt = Math.trunc(Number(cntStr));
      if (Number.isFinite(amt) && amt >= 0 && Number.isFinite(cnt) && cnt > 0) {
        const take = Math.min(rem, cnt);
        sum += take * amt;
        rem -= take;
      }
    }
    if (sum > 0) return Math.min(financedAmount, sum);
  }

  if (monthlyInstallment > 0) {
    return Math.min(financedAmount, dueCount * monthlyInstallment);
  }
  if (totalInstallments > 0) {
    return Math.min(financedAmount, (financedAmount / totalInstallments) * dueCount);
  }
  return 0;
}

export interface InstallmentEngineInput {
  deliveryStatus: DeliveryStatus;
  purchaseDate: string | null; // YYYY-MM-DD
  dueDay: number | null;
  startingMonth: number | null; // 1..12
  startingYear?: number | null;
  numberOfInstallments: number | null;
  sellingPrice: number;
  ourPrice?: number | null;
  marketPrice: number;
  discount: number;
  fine: number;
  downPayment: number;
  totalPaymentsReceived: number; // includes downPayment
  monthlyInstallment: number;
  monthlyInstallmentSpec?: string | null;
  asOfDate?: string; // YYYY-MM-DD
}

export interface InstallmentEngineOutput {
  finalSellingAmount: number;
  grossProfit: number;
  rawRemaining: number;
  remainingAmount: number;
  overpaidAmount: number;
  dueDatesPassed: number | null;
  overdueAmount: number;
  status: CustomerStatus;
  averageInstallment: number;
}

function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function getTodayPKT(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Exact integer-rupee/paisa installment calculation engine matching
 * NA_SHEET_2027_updated.xlsx formulas & ERP rules.
 */
export function evaluateInstallmentAccount(
  input: InstallmentEngineInput
): InstallmentEngineOutput {
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

  if (input.deliveryStatus === "cancelled") {
    return {
      finalSellingAmount: 0,
      grossProfit: 0,
      rawRemaining: 0,
      remainingAmount: 0,
      overpaidAmount: 0,
      dueDatesPassed: null,
      overdueAmount: 0,
      status: "CANCELLED",
      averageInstallment: 0,
    };
  }

  const finalSellingAmount = round2(Math.max(0, input.sellingPrice + input.fine));
  const effectiveOurPrice = input.ourPrice ?? input.sellingPrice;
  const grossProfit = round2(effectiveOurPrice - input.marketPrice - input.discount);
  const rawRemaining = round2(
    finalSellingAmount - input.totalPaymentsReceived - input.discount
  );
  const remainingAmount = round2(Math.max(0, rawRemaining));
  const overpaidAmount = round2(Math.max(0, -rawRemaining));
  const financedAmount = round2(
    Math.max(0, finalSellingAmount - input.downPayment - input.discount)
  );
  const numInst = input.numberOfInstallments ?? 0;
  const averageInstallment =
    numInst > 0 ? round2(Math.max(0, input.sellingPrice - input.downPayment) / numInst) : 0;

  let dueDatesPassed: number | null = null;
  if (
    input.purchaseDate &&
    input.startingMonth &&
    input.startingMonth >= 1 &&
    input.startingMonth <= 12 &&
    numInst > 0
  ) {
    const [pY = 2025, pM = 1] = input.purchaseDate.split("-").map(Number);
    const asOfStr = input.asOfDate || getTodayPKT();
    const [aY = 2025, aM = 1, aD = 1] = asOfStr.split("-").map(Number);
    const firstDueYear =
      input.startingYear ?? pY + (input.startingMonth < pM ? 1 : 0);
    const dueDay = input.dueDay ?? 10;
    const effDueDay = Math.min(dueDay, daysInMonth(aY, aM));
    const monthsDiff =
      (aY - firstDueYear) * 12 + (aM - input.startingMonth) + (aD > effDueDay ? 1 : 0);
    dueDatesPassed = Math.min(numInst, Math.max(0, monthsDiff));
  }

  let overdueAmount = 0;
  if (
    input.deliveryStatus !== "pending" &&
    remainingAmount >= 1 &&
    dueDatesPassed !== null
  ) {
    if (dueDatesPassed >= numInst) {
      overdueAmount = remainingAmount;
    } else {
      const expectedDue = calcScheduledDueForN({
        dueCount: dueDatesPassed,
        monthlyInstallment: input.monthlyInstallment,
        monthlyInstallmentSpec: input.monthlyInstallmentSpec,
        financedAmount,
        totalInstallments: numInst,
      });
      const instPaid = Math.max(0, input.totalPaymentsReceived - input.downPayment);
      overdueAmount = round2(Math.max(0, expectedDue - instPaid));
    }
  }

  let status: CustomerStatus;
  if (input.deliveryStatus === "pending") {
    status = "PENDING";
  } else if (input.sellingPrice === 0 || dueDatesPassed === null) {
    status = input.sellingPrice > 0 && remainingAmount < 1 ? "PAID" : "CHECK DATA";
  } else if (remainingAmount < 1) {
    status = "PAID";
  } else if (overdueAmount >= 1) {
    status = "OVERDUE";
  } else {
    status = "ON TRACK";
  }

  return {
    finalSellingAmount,
    grossProfit,
    rawRemaining,
    remainingAmount,
    overpaidAmount,
    dueDatesPassed,
    overdueAmount,
    status,
    averageInstallment,
  };
}

/**
 * Stock availability rule from NA_SHEET_2027_updated.xlsx:
 * 0 -> Out of Stock, 1..2 -> Low Stock, >2 -> In Stock
 */
export function getStockAvailability(quantity: number): StockAvailability {
  if (quantity <= 0) return "Out of Stock";
  if (quantity <= 2) return "Low Stock";
  return "In Stock";
}

/**
 * Generate a 1..24 month schedule preview with month-end clamping.
 */
export function generateSchedulePreview(params: {
  purchaseDate: string;
  startingMonth: number;
  startingYear?: number;
  dueDay: number;
  numberOfInstallments: number;
  financedAmount: number;
  monthlyInstallment?: number;
  monthlyInstallmentSpec?: string | null;
}): Array<{ installmentNumber: number; dueDate: string; amountDue: number }> {
  const {
    purchaseDate,
    startingMonth,
    dueDay,
    numberOfInstallments,
    financedAmount,
    monthlyInstallment = 0,
    monthlyInstallmentSpec,
  } = params;
  const [pY = 2025, pM = 1] = purchaseDate.split("-").map(Number);
  const startYear =
    params.startingYear ?? pY + (startingMonth < pM ? 1 : 0);
  const result: Array<{ installmentNumber: number; dueDate: string; amountDue: number }> = [];
  let cumPrev = 0;

  for (let i = 1; i <= numberOfInstallments; i += 1) {
    const totalMonths = startYear * 12 + (startingMonth - 1) + (i - 1);
    const y = Math.floor(totalMonths / 12);
    const m = (totalMonths % 12) + 1;
    const d = Math.min(dueDay, daysInMonth(y, m));
    const dueDate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

    let amountDue: number;
    if (i === numberOfInstallments) {
      amountDue = Math.max(0, Math.round((financedAmount - cumPrev) * 100) / 100);
    } else {
      const cumCurr = calcScheduledDueForN({
        dueCount: i,
        monthlyInstallment,
        monthlyInstallmentSpec,
        financedAmount,
        totalInstallments: numberOfInstallments,
      });
      amountDue = Math.max(0, Math.round((cumCurr - cumPrev) * 100) / 100);
      cumPrev += amountDue;
    }
    result.push({ installmentNumber: i, dueDate, amountDue });
  }
  return result;
}
