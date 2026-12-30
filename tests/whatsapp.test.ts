import { describe, expect, it } from "vitest";
import {
  buildPaymentReceiptWhatsAppMessage,
  buildWhatsAppClickToChatUrl,
  mapPaymentTypeToWhatsAppType,
  normalizeWhatsAppPhone,
} from "@/lib/whatsapp/service";
import type { InstallmentPayment } from "@/lib/types/installment";

function makeSamplePayment(overrides?: Partial<InstallmentPayment>): InstallmentPayment {
  return {
    id: "00000000-0000-4000-8000-000000000010",
    receipt_number: "RCP-2026-000042",
    payment_reference: "BANK-TRX-9988",
    idempotency_key: null,
    contract_id: "00000000-0000-4000-8000-000000000001",
    customer_id: "00000000-0000-4000-8000-000000000002",
    currency: "PKR",
    amount: "15000.50",
    allocated_amount: "15000.50",
    payment_method: "bank_transfer",
    payment_type: "installment",
    status: "confirmed",
    reverses_payment_id: null,
    reversal_reason: null,
    received_by_employee_id: "00000000-0000-4000-8000-000000000004",
    approved_by_employee_id: null,
    ledger_journal_id: null,
    paid_at: "2026-12-30T12:00:00.000Z",
    notes: null,
    created_at: "2026-12-30T12:00:00.000Z",
    contract: {
      id: "00000000-0000-4000-8000-000000000001",
      contract_number: "CTR-2026-000005",
      invoice_number: "INV-2026-000005",
      product_name_snapshot: "Inverter AC 1.5 Ton",
    },
    customer: {
      id: "00000000-0000-4000-8000-000000000002",
      customer_code: "CUST-001",
      full_name: "Usman Khan",
      cnic: "35202-1234567-1",
    },
    allocations: [
      {
        id: "00000000-0000-4000-8000-000000000020",
        payment_id: "00000000-0000-4000-8000-000000000010",
        schedule_id: "00000000-0000-4000-8000-000000001001",
        contract_id: "00000000-0000-4000-8000-000000000001",
        allocation_type: "payment",
        allocated_amount: "10000.00",
        reverses_allocation_id: null,
        created_at: "2026-12-30T12:00:00.000Z",
        schedule: {
          id: "00000000-0000-4000-8000-000000001001",
          installment_number: 1,
          due_date: "2026-12-30",
          status: "paid",
        },
      },
      {
        id: "00000000-0000-4000-8000-000000000021",
        payment_id: "00000000-0000-4000-8000-000000000010",
        schedule_id: "00000000-0000-4000-8000-000000001002",
        contract_id: "00000000-0000-4000-8000-000000000001",
        allocation_type: "payment",
        allocated_amount: "5000.50",
        reverses_allocation_id: null,
        created_at: "2026-12-30T12:00:00.000Z",
        schedule: {
          id: "00000000-0000-4000-8000-000000001002",
          installment_number: 2,
          due_date: "2027-01-30",
          status: "partial",
        },
      },
    ],
    ...overrides,
  };
}

describe("WhatsApp Payment Receipt Service", () => {
  it("normalizes Pakistani and international phone numbers to E.164 digits", () => {
    expect(normalizeWhatsAppPhone("0300-1234567")).toBe("923001234567");
    expect(normalizeWhatsAppPhone("+92 300 1234567")).toBe("923001234567");
    expect(normalizeWhatsAppPhone("00923001234567")).toBe("923001234567");
    expect(normalizeWhatsAppPhone("3001234567")).toBe("923001234567");
    expect(normalizeWhatsAppPhone("923001234567")).toBe("923001234567");
    expect(normalizeWhatsAppPhone("+971 50 123 4567")).toBe("971501234567");

    expect(() => normalizeWhatsAppPhone("")).toThrow();
    expect(() => normalizeWhatsAppPhone("12345")).toThrow();
  });

  it("maps every payment type to its WhatsApp message type", () => {
    expect(mapPaymentTypeToWhatsAppType("down_payment")).toBe("down_payment_receipt");
    expect(mapPaymentTypeToWhatsAppType("installment")).toBe("installment_receipt");
    expect(mapPaymentTypeToWhatsAppType("advance")).toBe("advance_receipt");
    expect(mapPaymentTypeToWhatsAppType("early_settlement")).toBe("settlement_receipt");
    expect(mapPaymentTypeToWhatsAppType("reversal")).toBe("reversal_notice");
    expect(mapPaymentTypeToWhatsAppType("refund")).toBe("refund_notice");
  });

  it("formats installment receipts with exact PKR amounts, allocations, remaining balance, and wa.me URL", () => {
    const payment = makeSamplePayment();
    const message = buildPaymentReceiptWhatsAppMessage(payment, {
      remainingBalance: "104999.50",
      receiptPdfUrl: "https://erp.example.com/api/payments/123/receipt",
      companyName: "ElectroEase ERP",
    });

    expect(message).toContain("*ElectroEase ERP*");
    expect(message).toContain("*INSTALLMENT PAYMENT RECEIPT*");
    expect(message).toContain("Assalam-o-Alaikum Usman Khan,");
    expect(message).toContain("RCP-2026-000042");
    expect(message).toContain("CTR-2026-000005");
    expect(message).toContain("PKR 15,000.50");
    expect(message).toContain("Inst #1 (2026-12-30): PKR 10,000.00");
    expect(message).toContain("Inst #2 (2027-01-30): PKR 5,000.50");
    expect(message).toContain("PKR 104,999.50");
    expect(message).toContain("https://erp.example.com/api/payments/123/receipt");

    const url = buildWhatsAppClickToChatUrl("923001234567", message);
    expect(url.startsWith("https://wa.me/923001234567?text=")).toBe(true);
    expect(decodeURIComponent(url.split("?text=")[1] ?? "")).toBe(message);
  });

  it("formats reversal/refund notices clearly with negative sign and reason", () => {
    const reversal = makeSamplePayment({
      payment_type: "refund",
      reversal_reason: "Defective unit returned",
      allocations: [],
    });
    const message = buildPaymentReceiptWhatsAppMessage(reversal, {
      companyName: "ElectroEase ERP",
    });
    expect(message).toContain("*REFUND VOUCHER*");
    expect(message).toContain("-PKR 15,000.50");
    expect(message).toContain("Defective unit returned");
  });
});
