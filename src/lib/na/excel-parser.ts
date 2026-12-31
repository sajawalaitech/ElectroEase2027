import * as XLSX from "xlsx";
import type {
  ExcelImportPreview,
  ImportIssue,
  ParsedCustomerPayment,
  ParsedCustomerRecord,
  ParsedExpenseRecord,
  ParsedStockRecord,
} from "@/lib/na/types";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  MONTH_SHORT,
  generateCustomerId,
  normalizeDeliveryStatus,
  normalizePakistanPhone,
  parseDueDay,
  parseMonthNumber,
} from "@/lib/na/calculations";

// Column indices (0-based) for 'Customers Data' installment pairs 1..12 and 13..24
// AC=28(date1), AD=29(amt1) ... AY=50(date12), AZ=51(amt12)
// BL=63(date13), BM=64(amt13) ... CH=85(date24), CI=86(amt24)
const INSTALLMENT_COLS: Array<{ instNum: number; dateCol: number; amtCol: number }> = [];
for (let i = 0; i < 12; i++) {
  INSTALLMENT_COLS.push({ instNum: i + 1, dateCol: 28 + i * 2, amtCol: 29 + i * 2 });
}
for (let i = 0; i < 12; i++) {
  INSTALLMENT_COLS.push({ instNum: 13 + i, dateCol: 63 + i * 2, amtCol: 64 + i * 2 });
}

function excelSerialToISO(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, "0");
    const d = String(raw.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    // Excel epoch: 1899-12-30 UTC
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400 * 1000;
    const dt = new Date(utcMs);
    return dt.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  if (!str) return null;
  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  // Numeric string Excel serial
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    return excelSerialToISO(Number(str));
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function toNumber(raw: unknown, fallback = 0): number {
  if (raw === null || raw === undefined || raw === "") return fallback;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : fallback;
  const cleaned = String(raw).replace(/,/g, "").trim();
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function toStr(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw).trim();
}

function colIdx(col: string): number {
  let n = 0;
  for (const ch of col) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

/**
 * Parse NA_SHEET_2027_updated.xlsx buffer (ArrayBuffer / Uint8Array / Buffer)
 * with complete validation, duplicate detection, and anomaly reporting.
 * Never mutates or hides historical anomalies.
 */
export function parseNAWorkbook(
  buffer: ArrayBuffer | Uint8Array | Buffer,
  filename = "NA_SHEET_2027_updated.xlsx"
): ExcelImportPreview {
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: false, raw: true });
  const issues: ImportIssue[] = [];
  const customers: ParsedCustomerRecord[] = [];
  const expenses: ParsedExpenseRecord[] = [];
  const stock: ParsedStockRecord[] = [];

  // ---------------------------------------------------------------------------
  // 1. Parse 'Customers Data'
  // ---------------------------------------------------------------------------
  const custSheetName = wb.SheetNames.find(
    (n) => n.trim().toLowerCase() === "customers data"
  );
  const seenCodes = new Map<string, number>();
  const duplicateCodeSet = new Set<string>();
  const overpaidSerials: number[] = [];

  if (!custSheetName || !wb.Sheets[custSheetName]) {
    issues.push({
      sheet: "Customers Data",
      row: 0,
      field: "Sheet",
      severity: "error",
      message: 'Required sheet "Customers Data" was not found in the workbook.',
    });
  } else {
    const ws = wb.Sheets[custSheetName]!;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: "",
      blankrows: false,
      raw: true,
    });

    // Skip header rows 1 & 2 (index 0 & 1); stop at Total row or empty name rows
    for (let i = 2; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      const excelRowNum = i + 1;
      const name = toStr(row[colIdx("B")]);
      const statusCell = toStr(row[colIdx("BB")]);
      if (!name || statusCell.toLowerCase() === "total") continue;

      const rawSerial = toNumber(row[colIdx("A")], 0);
      const serialNumber = rawSerial > 0 ? Math.trunc(rawSerial) : 10000 + i;
      const purchaseDate = excelSerialToISO(row[colIdx("N")]);
      const salaryDate = excelSerialToISO(row[colIdx("O")]);

      let legacyCode = toStr(row[colIdx("D")]);
      if (!legacyCode) {
        legacyCode = generateCustomerId(purchaseDate || "2025-01-01", serialNumber);
        issues.push({
          sheet: custSheetName,
          row: excelRowNum,
          field: "Customer I.D",
          severity: "warning",
          message: `Missing Customer ID for ${name}; generated ${legacyCode}.`,
        });
      }

      const prevRow = seenCodes.get(legacyCode);
      let isDuplicateCode = false;
      let customerCode = legacyCode;
      if (prevRow !== undefined) {
        isDuplicateCode = true;
        duplicateCodeSet.add(legacyCode);
        customerCode = `${legacyCode}-S${serialNumber}`;
        issues.push({
          sheet: custSheetName,
          row: excelRowNum,
          field: "Customer I.D",
          severity: "warning",
          message: `Duplicate Customer ID "${legacyCode}" (also on row ${prevRow}). Preserved original in legacy_customer_code and assigned unique ID "${customerCode}".`,
          rawValue: legacyCode,
        });
      } else {
        seenCodes.set(legacyCode, excelRowNum);
      }

      const contactRaw = toStr(row[colIdx("C")]);
      const primaryPhone = normalizePakistanPhone(contactRaw);
      if (contactRaw && !primaryPhone) {
        issues.push({
          sheet: custSheetName,
          row: excelRowNum,
          field: "Contact",
          severity: "warning",
          message: `Could not normalize phone "${contactRaw}" for ${name} (WhatsApp link requires manual check).`,
          rawValue: contactRaw,
        });
      }

      if (!purchaseDate) {
        issues.push({
          sheet: custSheetName,
          row: excelRowNum,
          field: "Purchase Date",
          severity: "warning",
          message: `Missing or invalid purchase date for ${name}.`,
          rawValue: toStr(row[colIdx("N")]),
        });
      }

      const deliveryStatus = normalizeDeliveryStatus(row[colIdx("F")]);
      const sellingPrice = toNumber(row[colIdx("T")], 0);
      const ourPriceRaw = row[colIdx("BD")];
      const ourPrice =
        ourPriceRaw !== "" && ourPriceRaw !== null && ourPriceRaw !== undefined
          ? toNumber(ourPriceRaw, sellingPrice)
          : null;
      const marketPrice = toNumber(row[colIdx("BC")], 0);
      const discount = Math.max(0, toNumber(row[colIdx("BE")], 0));
      const fine = toNumber(row[colIdx("S")], 0);
      const rtAdjustment = toNumber(row[colIdx("W")], 0);
      const downPayment = Math.max(0, toNumber(row[colIdx("AB")], 0));

      if (fine < 0) {
        issues.push({
          sheet: custSheetName,
          row: excelRowNum,
          field: "Fine",
          severity: "warning",
          message: `Historical negative fine/adjustment (${fine}) preserved for S.No ${serialNumber} (${name}).`,
          rawValue: String(fine),
        });
      }

      // Monthly installment: can be number OR tiered text like '14000*1,10000*5'
      const rawMonthly = row[colIdx("V")];
      let monthlyInstallment = 0;
      let monthlyInstallmentSpec: string | null = null;
      const monthlyStr = toStr(rawMonthly);
      if (monthlyStr.includes("*")) {
        monthlyInstallmentSpec = monthlyStr;
        const firstTok = monthlyStr.split(",")[0]?.split("*")[0];
        monthlyInstallment = toNumber(firstTok, 0);
        issues.push({
          sheet: custSheetName,
          row: excelRowNum,
          field: "Monthly Installment",
          severity: "warning",
          message: `Tiered installment schedule "${monthlyStr}" preserved for S.No ${serialNumber} (${name}).`,
          rawValue: monthlyStr,
        });
      } else {
        monthlyInstallment = toNumber(rawMonthly, 0);
      }

      const rawNumInst = Math.trunc(toNumber(row[colIdx("R")], 6));
      const numberOfInstallments =
        rawNumInst >= 1 && rawNumInst <= 24 ? rawNumInst : 6;
      if (rawNumInst < 1 || rawNumInst > 24) {
        issues.push({
          sheet: custSheetName,
          row: excelRowNum,
          field: "No of Installments",
          severity: "warning",
          message: `Unusual installment count (${rawNumInst}) for S.No ${serialNumber}; clamped to ${numberOfInstallments}.`,
          rawValue: String(rawNumInst),
        });
      }

      const dueDay = parseDueDay(row[colIdx("P")], 10);
      const startingMonth = parseMonthNumber(
        row[colIdx("Q")],
        purchaseDate
          ? ((Number(purchaseDate.slice(5, 7)) % 12) + 1)
          : 1
      );

      // Parse 24 installment payment slots
      const installments: ParsedCustomerPayment[] = [];
      let sumInstPayments = 0;
      for (const slot of INSTALLMENT_COLS) {
        const amtRaw = row[slot.amtCol];
        const amt = toNumber(amtRaw, 0);
        if (amt < 0) {
          issues.push({
            sheet: custSheetName,
            row: excelRowNum,
            field: `Installment ${slot.instNum}`,
            severity: "error",
            message: `Negative payment amount (${amt}) found for S.No ${serialNumber} (${name}).`,
            rawValue: String(amtRaw),
          });
          continue;
        }
        if (amt > 0) {
          const pDate = excelSerialToISO(row[slot.dateCol]) || purchaseDate || "2025-01-01";
          installments.push({
            installmentNumber: slot.instNum,
            paymentDate: pDate,
            amount: Math.round(amt * 100) / 100,
          });
          sumInstPayments += amt;
        }
      }

      const excelTotalRecovered = downPayment + sumInstPayments;
      const finalAmt = deliveryStatus === "cancelled" ? 0 : Math.max(0, sellingPrice + fine);
      const rawRem = finalAmt - excelTotalRecovered - discount;
      if (rawRem < -0.5 && deliveryStatus !== "cancelled") {
        overpaidSerials.push(serialNumber);
        issues.push({
          sheet: custSheetName,
          row: excelRowNum,
          field: "Remaining Amount",
          severity: "warning",
          message: `Historical overpayment detected for S.No ${serialNumber} (${name}): raw remaining = PKR ${Math.round(rawRem).toLocaleString("en-PK")}. Payments preserved verbatim; ERP clamps outstanding balance to PKR 0.`,
          rawValue: String(rawRem),
        });
      }

      const effectiveOur = ourPrice ?? 0;
      const excelProfit =
        deliveryStatus === "cancelled" ? 0 : effectiveOur - marketPrice - discount;

      customers.push({
        rowNumber: excelRowNum,
        serialNumber,
        customerCode,
        legacyCustomerCode: legacyCode,
        isDuplicateCode,
        fullName: name,
        contactRaw,
        primaryPhone,
        imeiLast4: toStr(row[colIdx("E")]).slice(-4),
        deliveryStatus,
        guarantor1: toStr(row[colIdx("G")]),
        guarantor2: toStr(row[colIdx("H")]),
        issuedBy: toStr(row[colIdx("I")]),
        chequeTaken: toStr(row[colIdx("J")]) || "No",
        boxTaken: toStr(row[colIdx("K")]) || "No",
        remarks: toStr(row[colIdx("L")]),
        productName: toStr(row[colIdx("M")]) || "Electronics Item",
        purchaseDate,
        salaryDate,
        dueDay,
        startingMonth,
        numberOfInstallments,
        fine,
        sellingPrice,
        ourPrice,
        marketPrice,
        discount,
        rtAdjustment,
        monthlyInstallment,
        monthlyInstallmentSpec,
        downPayment,
        installments,
        excelTotalRecovered,
        excelRemaining: Math.max(0, rawRem),
        excelStatus: statusCell || (rawRem < 1 ? "PAID" : "ON TRACK"),
        excelProfit,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Parse 'Expenses' (YEAR 2025..2032 blocks)
  // ---------------------------------------------------------------------------
  const expSheetName = wb.SheetNames.find(
    (n) => n.trim().toLowerCase() === "expenses"
  );
  if (expSheetName && wb.Sheets[expSheetName]) {
    const ws = wb.Sheets[expSheetName]!;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: "",
      blankrows: true,
      raw: true,
    });
    let currentYear: number | null = null;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      const firstCell = toStr(row[0]);
      const yearMatch = firstCell.match(/^YEAR\s+(\d{4})$/i);
      if (yearMatch) {
        currentYear = Number(yearMatch[1]);
        continue;
      }
      if (!currentYear) continue;
      if (
        !firstCell ||
        firstCell.toLowerCase() === "category" ||
        firstCell.toUpperCase().startsWith("TOTAL ")
      ) {
        if (firstCell.toUpperCase().startsWith("TOTAL ")) {
          currentYear = null;
        }
        continue;
      }
      const categoryName = firstCell;
      const remarks = toStr(row[14]); // Column O
      for (let m = 1; m <= 12; m++) {
        const amt = toNumber(row[m], 0);
        if (amt > 0) {
          expenses.push({
            rowNumber: i + 1,
            year: currentYear,
            month: m,
            categoryName,
            amount: Math.round(amt * 100) / 100,
            remarks: remarks ? `${remarks}` : "",
          });
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Parse 'Stock'
  // ---------------------------------------------------------------------------
  const stockSheetName = wb.SheetNames.find(
    (n) => n.trim().toLowerCase() === "stock"
  );
  if (stockSheetName && wb.Sheets[stockSheetName]) {
    const ws = wb.Sheets[stockSheetName]!;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: "",
      blankrows: false,
      raw: true,
    });
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      const sno = Math.trunc(toNumber(row[0], 0));
      const brand = toStr(row[1]);
      const model = toStr(row[2]);
      if (sno <= 0 || !model) continue;
      const quantity = Math.max(0, Math.trunc(toNumber(row[5], 0)));
      const price = Math.max(0, toNumber(row[6], 0));
      stock.push({
        rowNumber: i + 1,
        serialNumber: sno,
        brand: brand || "Generic",
        model,
        ram: toStr(row[3]),
        storage: toStr(row[4]),
        quantity,
        price,
      });
    }
  }

  // Compute summary
  const statusCounts: Record<string, number> = {};
  let totalSalesAmount = 0;
  let totalMarketCost = 0;
  let totalGrossProfit = 0;
  let totalRecovered = 0;
  let totalOutstanding = 0;
  let totalPayments = 0;

  for (const c of customers) {
    statusCounts[c.excelStatus] = (statusCounts[c.excelStatus] || 0) + 1;
    totalSalesAmount += c.ourPrice ?? 0;
    totalMarketCost += c.marketPrice;
    totalGrossProfit += c.excelProfit;
    totalRecovered += c.excelTotalRecovered;
    totalOutstanding += c.excelRemaining;
    totalPayments += c.installments.length + (c.downPayment > 0 ? 1 : 0);
  }
  const totalExpensesAmount = expenses.reduce((acc, e) => acc + e.amount, 0);

  return {
    filename,
    customers,
    expenses,
    stock,
    issues,
    summary: {
      totalCustomers: customers.length,
      totalPayments,
      totalExpenses: expenses.length,
      totalStockItems: stock.length,
      totalSalesAmount: Math.round(totalSalesAmount * 100) / 100,
      totalMarketCost: Math.round(totalMarketCost * 100) / 100,
      totalGrossProfit: Math.round(totalGrossProfit * 100) / 100,
      totalRecovered: Math.round(totalRecovered * 100) / 100,
      totalOutstanding: Math.round(totalOutstanding * 100) / 100,
      totalExpensesAmount: Math.round(totalExpensesAmount * 100) / 100,
      statusCounts,
      duplicateCodes: Array.from(duplicateCodeSet),
      overpaidSerials,
      errorCount: issues.filter((i) => i.severity === "error").length,
      warningCount: issues.filter((i) => i.severity === "warning").length,
    },
  };
}

export { DEFAULT_EXPENSE_CATEGORIES, MONTH_SHORT };
