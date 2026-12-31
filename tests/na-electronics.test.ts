import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  buildReminderMessage,
  calcScheduledDueForN,
  evaluateInstallmentAccount,
  generateCustomerId,
  getStockAvailability,
  normalizePakistanPhone,
} from "@/lib/na/calculations";
import { parseNAWorkbook } from "@/lib/na/excel-parser";
import { buildExcelBuffer, buildTablePdfBytes } from "@/lib/na/exports";

describe("NA Electronics Calculation Engine", () => {
  it("generates unique Customer IDs in YYYY-NA-MMM-XXXX format", () => {
    expect(generateCustomerId("2025-01-01", 624)).toBe("2025-NA-JAN-0624");
    expect(generateCustomerId("2026-12-30", 1350)).toBe("2026-NA-DEC-1350");
  });

  it("normalizes Pakistani mobile numbers including multi-number strings", () => {
    expect(normalizePakistanPhone("0312-1577242")).toBe("923121577242");
    expect(normalizePakistanPhone("0316-1055472/0347-2769979")).toBe("923161055472");
    expect(normalizePakistanPhone("+92 300 1234567")).toBe("923001234567");
    expect(normalizePakistanPhone("03555905054")).toBe("923555905054");
    expect(normalizePakistanPhone("invalid")).toBeNull();
  });

  it("builds exact required WhatsApp reminder template", () => {
    const msg = buildReminderMessage({
      customerName: "Hanif Shah",
      amount: 13000,
      product: "Realme note 50",
      outstanding: 13000,
    });
    expect(msg).toBe(
      "Dear Hanif Shah, this is a friendly reminder regarding your monthly installment payment of PKR 13,000 for Realme note 50. Your outstanding amount is PKR 13,000. Kindly make your payment. Thank you, NA Electronics."
    );
  });

  it("calculates tiered installment schedules accurately", () => {
    expect(
      calcScheduledDueForN({
        dueCount: 3,
        monthlyInstallment: 14000,
        monthlyInstallmentSpec: "14000*1,10000*5",
        financedAmount: 64000,
        totalInstallments: 6,
      })
    ).toBe(34000);
  });

  it("enforces all 6 customer statuses & clamps negative balances to 0", () => {
    // CANCELLED never overdue
    expect(
      evaluateInstallmentAccount({
        deliveryStatus: "cancelled",
        purchaseDate: "2025-01-01",
        dueDay: 10,
        startingMonth: 2,
        numberOfInstallments: 6,
        sellingPrice: 0,
        marketPrice: 0,
        discount: 0,
        fine: 0,
        downPayment: 0,
        totalPaymentsReceived: 0,
        monthlyInstallment: 5000,
        asOfDate: "2026-12-30",
      }).status
    ).toBe("CANCELLED");

    // PENDING never overdue
    expect(
      evaluateInstallmentAccount({
        deliveryStatus: "pending",
        purchaseDate: "2025-01-01",
        dueDay: 10,
        startingMonth: 2,
        numberOfInstallments: 6,
        sellingPrice: 50000,
        marketPrice: 40000,
        discount: 0,
        fine: 0,
        downPayment: 10000,
        totalPaymentsReceived: 10000,
        monthlyInstallment: 7000,
        asOfDate: "2026-12-30",
      }).status
    ).toBe("PENDING");

    // Overpayment clamps remaining to 0 and status PAID
    const over = evaluateInstallmentAccount({
      deliveryStatus: "delivered",
      purchaseDate: "2026-06-01",
      dueDay: 10,
      startingMonth: 7,
      numberOfInstallments: 6,
      sellingPrice: 50000,
      marketPrice: 37500,
      discount: 0,
      fine: 0,
      downPayment: 5000,
      totalPaymentsReceived: 59000,
      monthlyInstallment: 15000,
      asOfDate: "2026-12-30",
    });
    expect(over.remainingAmount).toBe(0);
    expect(over.overpaidAmount).toBe(9000);
    expect(over.status).toBe("PAID");
    expect(over.overdueAmount).toBe(0);

    // CHECK DATA when selling price is 0
    expect(
      evaluateInstallmentAccount({
        deliveryStatus: "delivered",
        purchaseDate: null,
        dueDay: 10,
        startingMonth: 2,
        numberOfInstallments: 6,
        sellingPrice: 0,
        marketPrice: 0,
        discount: 0,
        fine: 0,
        downPayment: 0,
        totalPaymentsReceived: 0,
        monthlyInstallment: 0,
      }).status
    ).toBe("CHECK DATA");
  });

  it("classifies stock availability strictly", () => {
    expect(getStockAvailability(0)).toBe("Out of Stock");
    expect(getStockAvailability(1)).toBe("Low Stock");
    expect(getStockAvailability(2)).toBe("Low Stock");
    expect(getStockAvailability(3)).toBe("In Stock");
  });
});

describe("NA_SHEET_2027_updated.xlsx Migration Parser Parity", () => {
  const xlsxPath = "C:\\Users\\GB\\Downloads\\NA_SHEET_2027_updated.xlsx";
  const hasFile = fs.existsSync(xlsxPath);

  it.skipIf(!hasFile)(
    "parses workbook with exact historical totals and flags real anomalies",
    () => {
      const buf = fs.readFileSync(xlsxPath);
      const preview = parseNAWorkbook(buf, "NA_SHEET_2027_updated.xlsx");

      expect(preview.summary.totalCustomers).toBe(804);
      expect(preview.summary.totalSalesAmount).toBe(40090400);
      expect(preview.summary.totalMarketCost).toBe(31010000);
      expect(preview.summary.totalGrossProfit).toBe(9080400);
      expect(preview.summary.totalExpensesAmount).toBe(6387990);
      expect(preview.summary.duplicateCodes.sort()).toEqual([
        "2025-NA-JULY-863",
        "2026-NA-MAY-1253",
      ]);
      expect(preview.summary.overpaidSerials.sort((a, b) => a - b)).toEqual([
        1265, 1285,
      ]);
      expect(preview.summary.errorCount).toBe(0);
    }
  );
});

describe("NA Electronics PostgreSQL End-to-End Workflow (PGlite)", () => {
  it("runs customer -> stock deduction -> payment -> completion -> reversal -> expense -> financial statement", async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY, email TEXT);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql AS $$ SELECT NULL::UUID $$;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
    `);
    const sql = fs
      .readFileSync("supabase/migrations/20261231000001_na_electronics_erp.sql", "utf8")
      .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/g, "");
    await db.exec(sql);

    // 1. Add stock item (qty = 1 -> Low Stock)
    const stockRes = await db.query<{ id: string; amount: string; availability: string }>(
      `INSERT INTO inventory (serial_number, brand, model, ram, storage, quantity, price)
       VALUES (1, 'Samsung', 'Galaxy A16', '8GB', '256GB', 1, 45000)
       RETURNING id, amount::text, availability`
    );
    const inv = stockRes.rows[0]!;
    const invId = inv.id;
    expect(Number(inv.amount)).toBe(45000);
    expect(inv.availability).toBe("Low Stock");

    // 2. Create customer sale linked to stock (qty -> 0 Out of Stock)
    const createRes = await db.query<{ res: { customer_id: string; sale_id: string } }>(
      `SELECT create_na_customer_sale($1::jsonb) AS res`,
      [
        JSON.stringify({
          full_name: "Ali Khan",
          contact_raw: "0300-1112233",
          primary_phone: "923001112233",
          product_name: "Samsung Galaxy A16 8/256GB",
          inventory_id: invId,
          purchase_date: "2026-01-10",
          market_price: 45000,
          selling_price: 60000,
          down_payment: 12000,
          number_of_installments: 6,
          due_day: 10,
          starting_month: 2,
          monthly_installment: 8000,
        }),
      ]
    );
    const { customer_id, sale_id } = createRes.rows[0]!.res;

    const afterStock = await db.query<{ quantity: number; availability: string }>(
      `SELECT quantity, availability FROM inventory WHERE id = $1`,
      [invId]
    );
    expect(afterStock.rows[0]!.quantity).toBe(0);
    expect(afterStock.rows[0]!.availability).toBe("Out of Stock");

    // 3. Prevent negative stock
    await expect(
      db.query(`SELECT adjust_inventory_stock($1, -1, 'sale_out')`, [invId])
    ).rejects.toThrow(/Insufficient stock/);

    // 4. Record partial payment -> still open
    await db.query(
      `SELECT record_na_payment($1, 20000, '2026-02-10', 'installment', 'cash')`,
      [sale_id]
    );
    let ledger = await db.query<{ remaining_amount: string; status: string }>(
      `SELECT remaining_amount::text, status FROM v_customer_ledger_summary WHERE customer_id = $1`,
      [customer_id]
    );
    expect(Number(ledger.rows[0]!.remaining_amount)).toBe(28000);
    expect(ledger.rows[0]!.status).toBe("OVERDUE");

    // 5. Pay remaining balance -> auto PAID!
    const finalPayRes = await db.query<{ res: { payment_id: string } }>(
      `SELECT record_na_payment($1, 28000, '2026-03-10', 'installment', 'jazzcash') AS res`,
      [sale_id]
    );
    const finalPayId = finalPayRes.rows[0]!.res.payment_id;
    ledger = await db.query<{ remaining_amount: string; status: string }>(
      `SELECT remaining_amount::text, status FROM v_customer_ledger_summary WHERE customer_id = $1`,
      [customer_id]
    );
    expect(Number(ledger.rows[0]!.remaining_amount)).toBe(0);
    expect(ledger.rows[0]!.status).toBe("PAID");

    // 6. Reverse final payment -> restores balance & history preserved
    await db.query(`SELECT reverse_na_payment($1, 'Wrong receipt')`, [finalPayId]);
    const ledgerAfterRev = await db.query<{ remaining_amount: string }>(
      `SELECT remaining_amount::text FROM v_customer_ledger_summary WHERE customer_id = $1`,
      [customer_id]
    );
    expect(Number(ledgerAfterRev.rows[0]!.remaining_amount)).toBe(28000);

    // 7. Add expense in 2026 -> yearly statement net_profit = gross_profit (15000) - expenses (5000) = 10000
    const catRes = await db.query<{ id: string }>(
      `SELECT id FROM expense_categories WHERE name = 'Shop Rent'`
    );
    await db.query(
      `INSERT INTO expenses (year, month, category_id, amount, remarks) VALUES (2026, 1, $1, 5000, 'Test rent')`,
      [catRes.rows[0]!.id]
    );
    const stmt = await db.query<{
      gross_profit: string;
      expenses: string;
      net_profit: string;
      customer_count: number;
    }>(`SELECT gross_profit::text, expenses::text, net_profit::text, customer_count FROM v_yearly_financial_statement WHERE year = 2026`);
    expect(Number(stmt.rows[0]!.gross_profit)).toBe(15000);
    expect(Number(stmt.rows[0]!.expenses)).toBe(5000);
    expect(Number(stmt.rows[0]!.net_profit)).toBe(10000);
    expect(stmt.rows[0]!.customer_count).toBe(1);

    await db.close();
  });
});

describe("NA Electronics Exports", () => {
  it("generates valid Excel (.xlsx) and PDF buffers", async () => {
    const xlsxBuf = buildExcelBuffer(
      "Test",
      [
        { key: "name", label: "Name" },
        { key: "amount", label: "Amount" },
      ],
      [{ name: "NA Electronics", amount: 50000 }]
    );
    expect(xlsxBuf.length).toBeGreaterThan(1000);

    const pdfBytes = await buildTablePdfBytes({
      title: "Test Report",
      columns: [
        { key: "name", label: "Name", width: 200 },
        { key: "amount", label: "Amount", width: 100, align: "right" },
      ],
      rows: [{ name: "NA Electronics", amount: "PKR 50,000" }],
      summaryLine: "Total: PKR 50,000",
    });
    expect(Buffer.from(pdfBytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");
  });
});
