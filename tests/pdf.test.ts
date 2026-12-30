import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { calculateInstallmentPlan } from "@/lib/installment/calculator";
import {
  generateContractAgreementPdf,
  generatePaymentReceiptPdf,
} from "@/lib/pdf/generator";
import type { ContractDetail, InstallmentPayment } from "@/lib/types/installment";

describe("PDF Agreement & Payment Receipt Generation", () => {
  it("generates a valid multi-row Agreement & Sales Invoice PDF for a 24-month plan", async () => {
    const plan = calculateInstallmentPlan({
      installmentPrice: "249999.95",
      downPaymentPct: 20,
      durationMonths: 24,
      startDate: "2026-01-31",
    });

    const contract: ContractDetail = {
      id: "00000000-0000-4000-8000-000000000001",
      contract_number: "CTR-2026-000001",
      invoice_number: "INV-2026-000001",
      customer_id: "00000000-0000-4000-8000-000000000002",
      product_id: "00000000-0000-4000-8000-000000000003",
      sales_employee_id: "00000000-0000-4000-8000-000000000004",
      approved_by_employee_id: null,
      product_name_snapshot: "Smart LED TV 65 Inch 4K",
      product_sku_snapshot: "TV-65-4K",
      currency: "PKR",
      cash_price_snapshot: "210000.00",
      installment_price_snapshot: plan.installmentPrice,
      down_payment_pct: plan.downPaymentPct,
      down_payment_amount: plan.downPaymentAmount,
      financed_amount: plan.financedAmount,
      duration_months: 24,
      regular_installment_amount: plan.regularInstallmentAmount,
      final_installment_amount: plan.finalInstallmentAmount,
      down_payment_paid: plan.downPaymentAmount,
      installments_paid: "0.00",
      total_paid: plan.downPaymentAmount,
      remaining_balance: plan.financedAmount,
      rebate_amount: "0.00",
      start_date: plan.startDate,
      first_due_date: plan.firstDueDate,
      maturity_date: plan.maturityDate,
      status: "active",
      sale_journal_id: null,
      settled_at: null,
      cancelled_at: null,
      cancelled_by_employee_id: null,
      cancellation_reason: null,
      notes: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      customer: {
        id: "00000000-0000-4000-8000-000000000002",
        customer_code: "CUST-001",
        full_name: "Test Verified Customer",
        cnic: "35202-1234567-1",
        phone: "03001234567",
        address: "Gulberg III",
        city: "Lahore",
      },
      sales_employee: {
        id: "00000000-0000-4000-8000-000000000004",
        employee_code: "EMP-001",
        full_name: "Ali Sales",
        role: "sales",
      },
      schedules: plan.schedule.map((s) => ({
        id: `00000000-0000-4000-8000-0000000010${String(s.installmentNumber).padStart(2, "0")}`,
        contract_id: "00000000-0000-4000-8000-000000000001",
        installment_number: s.installmentNumber,
        due_date: s.dueDate,
        currency: "PKR",
        amount_due: s.amountDue,
        amount_paid: "0.00",
        remaining_amount: s.amountDue,
        is_final_installment: s.isFinalInstallment,
        status: "pending",
        overdue_since: null,
        paid_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })),
      payments: [],
      reconciliation: null,
    };

    const bytes = await generateContractAgreementPdf(contract);
    expect(Buffer.from(bytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it("generates a valid Payment Receipt PDF with allocation breakdown", async () => {
    const payment: InstallmentPayment = {
      id: "00000000-0000-4000-8000-000000000010",
      receipt_number: "RCP-2026-000001",
      payment_reference: "BANK-001",
      idempotency_key: null,
      contract_id: "00000000-0000-4000-8000-000000000001",
      customer_id: "00000000-0000-4000-8000-000000000002",
      currency: "PKR",
      amount: "25000.00",
      allocated_amount: "25000.00",
      payment_method: "bank_transfer",
      payment_type: "installment",
      status: "confirmed",
      reverses_payment_id: null,
      reversal_reason: null,
      received_by_employee_id: "00000000-0000-4000-8000-000000000004",
      approved_by_employee_id: null,
      ledger_journal_id: null,
      paid_at: new Date().toISOString(),
      notes: null,
      created_at: new Date().toISOString(),
      contract: {
        id: "00000000-0000-4000-8000-000000000001",
        contract_number: "CTR-2026-000001",
        invoice_number: "INV-2026-000001",
        product_name_snapshot: "Smart LED TV 65 Inch 4K",
      },
      customer: {
        id: "00000000-0000-4000-8000-000000000002",
        customer_code: "CUST-001",
        full_name: "Test Verified Customer",
        cnic: "35202-1234567-1",
      },
      received_by: {
        id: "00000000-0000-4000-8000-000000000004",
        employee_code: "EMP-001",
        full_name: "Ali Sales",
      },
      allocations: [
        {
          id: "00000000-0000-4000-8000-000000000020",
          payment_id: "00000000-0000-4000-8000-000000000010",
          schedule_id: "00000000-0000-4000-8000-000000001001",
          contract_id: "00000000-0000-4000-8000-000000000001",
          allocation_type: "payment",
          allocated_amount: "25000.00",
          reverses_allocation_id: null,
          created_at: new Date().toISOString(),
          schedule: {
            id: "00000000-0000-4000-8000-000000001001",
            installment_number: 1,
            due_date: "2026-02-28",
            status: "paid",
          },
        },
      ],
    };

    const bytes = await generatePaymentReceiptPdf(payment, "174999.96");
    expect(Buffer.from(bytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBe(1);
  });
});
