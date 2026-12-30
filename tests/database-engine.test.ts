import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { calculateInstallmentPlan } from "@/lib/installment/calculator";
import { SUPPORTED_DURATIONS } from "@/lib/types/installment";

const SCHEMA_SQL = readFileSync(
  path.resolve(__dirname, "../supabase/migrations/20261230000001_installment_schema.sql"),
  "utf8"
).replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/gi, "");

const FUNCTIONS_SQL = readFileSync(
  path.resolve(__dirname, "../supabase/migrations/20261230000002_installment_functions.sql"),
  "utf8"
);

interface Fixtures {
  db: PGlite;
  salesEmpId: string;
  managerEmpId: string;
  verifiedCustomerId: string;
  unverifiedCustomerId: string;
  productId: string;
}

async function setupDb(): Promise<Fixtures> {
  const db = new PGlite();
  await db.exec(SCHEMA_SQL);
  await db.exec(FUNCTIONS_SQL);

  const salesEmp = await db.query<{ id: string }>(`
    INSERT INTO employees (employee_code, full_name, email, role, can_override_down_payment, can_approve_reversal, can_cancel_contract)
    VALUES ('EMP-001', 'Ali Sales', 'ali@electro.test', 'sales', false, false, false)
    RETURNING id
  `);
  const managerEmp = await db.query<{ id: string }>(`
    INSERT INTO employees (employee_code, full_name, email, role, can_override_down_payment, can_approve_reversal, can_cancel_contract)
    VALUES ('EMP-002', 'Sara Manager', 'sara@electro.test', 'manager', true, true, true)
    RETURNING id
  `);
  const verifiedCust = await db.query<{ id: string }>(
    `
    INSERT INTO customers (customer_code, full_name, cnic, phone, address, city, is_verified, verified_at, verified_by_employee_id)
    VALUES ('CUST-001', 'Usman Khan', '35202-1234567-1', '03001234567', '12 Model Town', 'Lahore', true, now(), $1)
    RETURNING id
  `,
    [managerEmp.rows[0]!.id]
  );
  const unverifiedCust = await db.query<{ id: string }>(`
    INSERT INTO customers (customer_code, full_name, cnic, phone, address, city, is_verified)
    VALUES ('CUST-002', 'Unverified Buyer', '35202-7654321-9', '03009876543', '99 Johar Town', 'Lahore', false)
    RETURNING id
  `);
  const product = await db.query<{ id: string }>(`
    INSERT INTO products (sku, name, category, cash_selling_price, installment_selling_price, stock_quantity)
    VALUES ('AC-INV-15', 'Inverter AC 1.5 Ton', 'Cooling', 120000.00, 150000.00, 5)
    RETURNING id
  `);

  return {
    db,
    salesEmpId: salesEmp.rows[0]!.id,
    managerEmpId: managerEmp.rows[0]!.id,
    verifiedCustomerId: verifiedCust.rows[0]!.id,
    unverifiedCustomerId: unverifiedCust.rows[0]!.id,
    productId: product.rows[0]!.id,
  };
}

async function assertReconciled(db: PGlite, contractId: string) {
  const res = await db.query<{ is_reconciled: boolean; total_debits: string; total_credits: string }>(
    `SELECT * FROM get_ledger_reconciliation($1)`,
    [contractId]
  );
  expect(res.rows[0]?.is_reconciled).toBe(true);
  expect(res.rows[0]?.total_debits).toBe(res.rows[0]?.total_credits);
}

describe("PostgreSQL Installment Engine (Real PGlite Database)", () => {
  let fx: Fixtures;

  beforeEach(async () => {
    fx = await setupDb();
  });

  it("1-4. matches TypeScript engine to the exact paisa across all durations and prices", async () => {
    const testPrices = ["100000.00", "149999.99", "99999.95", "100.03", "0.05"];
    for (const price of testPrices) {
      for (const pct of [0, 20, 33.33]) {
        for (const duration of SUPPORTED_DURATIONS) {
          const tsPlan = calculateInstallmentPlan({
            installmentPrice: price,
            downPaymentPct: pct,
            durationMonths: duration,
          });
          const pgRes = await fx.db.query<{
            down_payment_amount: string;
            financed_amount: string;
            regular_installment_amount: string;
            final_installment_amount: string;
            schedule_total: string;
          }>(`SELECT * FROM calculate_installment_plan($1, $2, $3)`, [
            price,
            pct,
            duration,
          ]);
          const row = pgRes.rows[0]!;
          expect(row.down_payment_amount).toBe(tsPlan.downPaymentAmount);
          expect(row.financed_amount).toBe(tsPlan.financedAmount);
          expect(row.regular_installment_amount).toBe(tsPlan.regularInstallmentAmount);
          expect(row.final_installment_amount).toBe(tsPlan.finalInstallmentAmount);
          expect(row.schedule_total).toBe(tsPlan.financedAmount);
        }
      }
    }
  });

  it("creates contract atomically, rejects unverified customer & unauthorized DP override, and preserves snapshot after product price change", async () => {
    // Reject unverified customer
    await expect(
      fx.db.query(
        `SELECT create_installment_contract($1, $2, $3, 12, 20.00, 'cash')`,
        [fx.unverifiedCustomerId, fx.productId, fx.salesEmpId]
      )
    ).rejects.toThrow(/must be verified/);

    // Reject unauthorized down payment override
    await expect(
      fx.db.query(
        `SELECT create_installment_contract($1, $2, $3, 12, 10.00, 'cash')`,
        [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
      )
    ).rejects.toThrow(/authorized employee/);

    // Authorized contract creation with 20% default DP
    const createRes = await fx.db.query<{ res: { contract_id: string; financed_amount: number } }>(
      `SELECT create_installment_contract($1, $2, $3, 3, 20.00, 'cash', 'DP-REF-001', NULL, '2026-01-15') AS res`,
      [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
    );
    const contractId = createRes.rows[0]!.res.contract_id;

    // Verify stock deducted atomically
    const stockRes = await fx.db.query<{ stock_quantity: number }>(
      `SELECT stock_quantity FROM products WHERE id = $1`,
      [fx.productId]
    );
    expect(stockRes.rows[0]?.stock_quantity).toBe(4);

    // Update product price dramatically -> existing contract snapshot must remain unchanged!
    await fx.db.query(
      `UPDATE products SET cash_selling_price = 160000.00, installment_selling_price = 210000.00 WHERE id = $1`,
      [fx.productId]
    );
    const contractCheck = await fx.db.query<{
      cash_price_snapshot: string;
      installment_price_snapshot: string;
      down_payment_amount: string;
      financed_amount: string;
    }>(`SELECT cash_price_snapshot, installment_price_snapshot, down_payment_amount, financed_amount FROM installment_contracts WHERE id = $1`, [
      contractId,
    ]);
    expect(contractCheck.rows[0]).toEqual({
      cash_price_snapshot: "120000.00",
      installment_price_snapshot: "150000.00",
      down_payment_amount: "30000.00",
      financed_amount: "120000.00",
    });

    // Direct tampering with contract snapshot must fail
    await expect(
      fx.db.query(
        `UPDATE installment_contracts SET installment_price_snapshot = 210000.00 WHERE id = $1`,
        [contractId]
      )
    ).rejects.toThrow(/immutable/);

    // Direct deletion of contract must fail
    await expect(
      fx.db.query(`DELETE FROM installment_contracts WHERE id = $1`, [contractId])
    ).rejects.toThrow(/prohibited/);

    // Product price audit log recorded
    const auditRes = await fx.db.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE entity_id = $1 AND action = 'price_updated'`,
      [fx.productId]
    );
    expect(auditRes.rows).toHaveLength(1);

    await assertReconciled(fx.db, contractId);
  });

  it("5. handles partial payments accurately across multiple receipts", async () => {
    const createRes = await fx.db.query<{ res: { contract_id: string } }>(
      `SELECT create_installment_contract($1, $2, $3, 3, 20.00, 'cash', 'DP-P5', NULL, '2026-01-10') AS res`,
      [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
    );
    const contractId = createRes.rows[0]!.res.contract_id; // Financed 120,000 -> 40,000 x 3

    await fx.db.query(
      `SELECT record_installment_payment($1, 15000.00, 'cash', 'PAY-P5-1', $2, NULL, '2026-02-10T10:00:00Z')`,
      [contractId, fx.salesEmpId]
    );

    let s1 = await fx.db.query<{ amount_paid: string; remaining_amount: string; status: string }>(
      `SELECT amount_paid, remaining_amount, status FROM installment_schedules WHERE contract_id = $1 AND installment_number = 1`,
      [contractId]
    );
    expect(s1.rows[0]).toEqual({
      amount_paid: "15000.00",
      remaining_amount: "25000.00",
      status: "partial",
    });

    await fx.db.query(
      `SELECT record_installment_payment($1, 25000.00, 'bank_transfer', 'PAY-P5-2', $2, NULL, '2026-02-15T10:00:00Z')`,
      [contractId, fx.salesEmpId]
    );

    s1 = await fx.db.query(
      `SELECT amount_paid, remaining_amount, status FROM installment_schedules WHERE contract_id = $1 AND installment_number = 1`,
      [contractId]
    );
    expect(s1.rows[0]).toEqual({
      amount_paid: "40000.00",
      remaining_amount: "0.00",
      status: "paid",
    });

    await assertReconciled(fx.db, contractId);
  });

  it("6. handles advance multi-installment FIFO payments", async () => {
    const createRes = await fx.db.query<{ res: { contract_id: string } }>(
      `SELECT create_installment_contract($1, $2, $3, 3, 20.00, 'cash', 'DP-P6', NULL, '2026-01-10') AS res`,
      [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
    );
    const contractId = createRes.rows[0]!.res.contract_id; // Due dates: Feb 10, Mar 10, Apr 10

    const payRes = await fx.db.query<{
      res: { payment_type: string; allocations: Array<{ installment_number: number; allocated_amount: number }> };
    }>(
      `SELECT record_installment_payment($1, 95000.00, 'bank_transfer', 'PAY-ADV-1', $2, NULL, '2026-01-20T10:00:00Z') AS res`,
      [contractId, fx.salesEmpId]
    );
    expect(payRes.rows[0]!.res.payment_type).toBe("advance");
    expect(payRes.rows[0]!.res.allocations).toHaveLength(3);

    const scheds = await fx.db.query<{ installment_number: number; amount_paid: string; status: string }>(
      `SELECT installment_number, amount_paid, status FROM installment_schedules WHERE contract_id = $1 ORDER BY installment_number`,
      [contractId]
    );
    expect(scheds.rows).toEqual([
      { installment_number: 1, amount_paid: "40000.00", status: "paid" },
      { installment_number: 2, amount_paid: "40000.00", status: "paid" },
      { installment_number: 3, amount_paid: "15000.00", status: "partial" },
    ]);

    await assertReconciled(fx.db, contractId);
  });

  it("7. detects overdue installments and restores contract status once cleared", async () => {
    const createRes = await fx.db.query<{ res: { contract_id: string } }>(
      `SELECT create_installment_contract($1, $2, $3, 3, 20.00, 'cash', 'DP-P7', NULL, '2026-01-10') AS res`,
      [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
    );
    const contractId = createRes.rows[0]!.res.contract_id;

    // Run overdue detection as of 2026-03-15 (Feb 10 & Mar 10 are past due)
    const odRes = await fx.db.query<{ res: { schedules_marked_overdue: number; contracts_marked_overdue: number } }>(
      `SELECT mark_overdue_installments('2026-03-15') AS res`
    );
    expect(odRes.rows[0]!.res.schedules_marked_overdue).toBe(2);
    expect(odRes.rows[0]!.res.contracts_marked_overdue).toBe(1);

    // Clear both overdue installments
    const payRes = await fx.db.query<{ res: { contract_status: string } }>(
      `SELECT record_installment_payment($1, 80000.00, 'cash', 'PAY-OD-CLEAR', $2, NULL, '2026-03-15T12:00:00Z') AS res`,
      [contractId, fx.salesEmpId]
    );
    expect(payRes.rows[0]!.res.contract_status).toBe("active");
    await assertReconciled(fx.db, contractId);
  });

  it("8. completes early settlement atomically with zero AR balance", async () => {
    const createRes = await fx.db.query<{ res: { contract_id: string } }>(
      `SELECT create_installment_contract($1, $2, $3, 6, 20.00, 'cash', 'DP-P8', NULL, '2026-01-10') AS res`,
      [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
    );
    const contractId = createRes.rows[0]!.res.contract_id;

    await fx.db.query(
      `SELECT record_installment_payment($1, 20000.00, 'cash', 'PAY-P8-1', $2, NULL, '2026-02-10T10:00:00Z')`,
      [contractId, fx.salesEmpId]
    );

    const setRes = await fx.db.query<{ res: { status: string; settled_amount: number } }>(
      `SELECT process_early_settlement($1, 'bank_transfer', 'SETL-P8-1', $2) AS res`,
      [contractId, fx.salesEmpId]
    );
    expect(setRes.rows[0]!.res.status).toBe("settled");
    expect(Number(setRes.rows[0]!.res.settled_amount)).toBe(100000);

    const recon = await fx.db.query<{ ar_ledger_balance: string; is_reconciled: boolean }>(
      `SELECT ar_ledger_balance, is_reconciled FROM get_ledger_reconciliation($1)`,
      [contractId]
    );
    expect(recon.rows[0]).toEqual({
      ar_ledger_balance: "0.00",
      is_reconciled: true,
    });
  });

  it("9. prevents duplicate payment references and replays idempotency keys safely", async () => {
    const createRes = await fx.db.query<{ res: { contract_id: string } }>(
      `SELECT create_installment_contract($1, $2, $3, 3, 20.00, 'cash', 'DP-P9', NULL, '2026-01-10') AS res`,
      [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
    );
    const contractId = createRes.rows[0]!.res.contract_id;

    await fx.db.query(
      `SELECT record_installment_payment($1, 10000.00, 'jazzcash', 'TRX-DUP-1', $2, 'IDEM-KEY-1')`,
      [contractId, fx.salesEmpId]
    );

    // Duplicate reference rejected
    await expect(
      fx.db.query(
        `SELECT record_installment_payment($1, 10000.00, 'jazzcash', 'TRX-DUP-1', $2)`,
        [contractId, fx.salesEmpId]
      )
    ).rejects.toThrow(/Duplicate payment reference/);

    // Same idempotency key replays cleanly without double-charging
    const replay = await fx.db.query<{ res: { idempotent_replay: boolean } }>(
      `SELECT record_installment_payment($1, 10000.00, 'jazzcash', 'TRX-NEW-REF', $2, 'IDEM-KEY-1') AS res`,
      [contractId, fx.salesEmpId]
    );
    expect(replay.rows[0]!.res.idempotent_replay).toBe(true);

    await assertReconciled(fx.db, contractId);
  });

  it("10. reverses payment via linked reversal transaction without deleting records", async () => {
    const createRes = await fx.db.query<{ res: { contract_id: string } }>(
      `SELECT create_installment_contract($1, $2, $3, 3, 20.00, 'cash', 'DP-P10', NULL, '2026-01-10') AS res`,
      [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
    );
    const contractId = createRes.rows[0]!.res.contract_id;

    const payRes = await fx.db.query<{ res: { payment_id: string } }>(
      `SELECT record_installment_payment($1, 50000.00, 'bank_transfer', 'PAY-REV-1', $2) AS res`,
      [contractId, fx.salesEmpId]
    );
    const paymentId = payRes.rows[0]!.res.payment_id;

    // Unauthorized reversal rejected
    await expect(
      fx.db.query(
        `SELECT reverse_installment_payment($1, 'Wrong cheque bounced', $2)`,
        [paymentId, fx.salesEmpId]
      )
    ).rejects.toThrow(/not authorized/);

    // Direct deletion of payment rejected
    await expect(
      fx.db.query(`DELETE FROM installment_payments WHERE id = $1`, [paymentId])
    ).rejects.toThrow(/prohibited/);

    // Authorized reversal succeeds and restores exact balances
    await fx.db.query(
      `SELECT reverse_installment_payment($1, 'Bank transfer bounced', $2, false)`,
      [paymentId, fx.managerEmpId]
    );

    // Double reversal rejected
    await expect(
      fx.db.query(
        `SELECT reverse_installment_payment($1, 'Second attempt', $2, false)`,
        [paymentId, fx.managerEmpId]
      )
    ).rejects.toThrow(/already been reversed/);

    const ctr = await fx.db.query<{ remaining_balance: string; installments_paid: string }>(
      `SELECT remaining_balance, installments_paid FROM installment_contracts WHERE id = $1`,
      [contractId]
    );
    expect(ctr.rows[0]).toEqual({
      remaining_balance: "120000.00",
      installments_paid: "0.00",
    });

    await assertReconciled(fx.db, contractId);
  });

  it("11. serializes concurrent payment requests without overpayment or double allocation", async () => {
    const createRes = await fx.db.query<{ res: { contract_id: string } }>(
      `SELECT create_installment_contract($1, $2, $3, 3, 20.00, 'cash', 'DP-P11', NULL, '2026-01-10') AS res`,
      [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
    );
    const contractId = createRes.rows[0]!.res.contract_id; // Remaining: 120,000.00

    // Fire 3 concurrent payment requests of 60,000 each -> at most 2 can succeed (total 120,000), 3rd must reject!
    const results = await Promise.allSettled([
      fx.db.query(
        `SELECT record_installment_payment($1, 60000.00, 'cash', 'CONC-1', $2)`,
        [contractId, fx.salesEmpId]
      ),
      fx.db.query(
        `SELECT record_installment_payment($1, 60000.00, 'cash', 'CONC-2', $2)`,
        [contractId, fx.salesEmpId]
      ),
      fx.db.query(
        `SELECT record_installment_payment($1, 60000.00, 'cash', 'CONC-3', $2)`,
        [contractId, fx.salesEmpId]
      ),
    ]);

    const succeeded = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(succeeded).toHaveLength(2);
    expect(failed).toHaveLength(1);

    const ctr = await fx.db.query<{ remaining_balance: string; status: string }>(
      `SELECT remaining_balance, status FROM installment_contracts WHERE id = $1`,
      [contractId]
    );
    expect(ctr.rows[0]).toEqual({
      remaining_balance: "0.00",
      status: "completed",
    });

    await assertReconciled(fx.db, contractId);
  });

  it("12. cancels contract atomically, refunds confirmed payments, restocks inventory, and zeroes AR ledger", async () => {
    const createRes = await fx.db.query<{ res: { contract_id: string } }>(
      `SELECT create_installment_contract($1, $2, $3, 3, 20.00, 'cash', 'DP-P12', NULL, '2026-01-10') AS res`,
      [fx.verifiedCustomerId, fx.productId, fx.salesEmpId]
    );
    const contractId = createRes.rows[0]!.res.contract_id;

    await fx.db.query(
      `SELECT record_installment_payment($1, 40000.00, 'cash', 'PAY-P12-1', $2)`,
      [contractId, fx.salesEmpId]
    );

    // Reject cancellation without refund flag when confirmed payments exist
    await expect(
      fx.db.query(
        `SELECT cancel_installment_contract($1, 'Customer changed mind', $2, false)`,
        [contractId, fx.managerEmpId]
      )
    ).rejects.toThrow(/confirmed payment/);

    // Authorized cancellation with linked refunds
    const cancelRes = await fx.db.query<{
      res: { status: string; refunded_total: number; stock_after: number };
    }>(
      `SELECT cancel_installment_contract($1, 'Defective unit returned within policy', $2, true) AS res`,
      [contractId, fx.managerEmpId]
    );
    expect(cancelRes.rows[0]!.res.status).toBe("cancelled");
    expect(Number(cancelRes.rows[0]!.res.refunded_total)).toBe(70000); // 30k DP + 40k Inst 1
    expect(cancelRes.rows[0]!.res.stock_after).toBe(5); // Restocked to original 5!

    const recon = await fx.db.query<{ ar_ledger_balance: string; is_reconciled: boolean }>(
      `SELECT ar_ledger_balance, is_reconciled FROM get_ledger_reconciliation($1)`,
      [contractId]
    );
    expect(recon.rows[0]).toEqual({
      ar_ledger_balance: "0.00",
      is_reconciled: true,
    });
  });
});
