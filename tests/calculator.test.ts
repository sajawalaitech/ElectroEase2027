import { describe, expect, it } from "vitest";
import {
  addMonthsClamped,
  calculateEarlySettlementQuote,
  calculateInstallmentPlan,
  previewPaymentAllocation,
} from "@/lib/installment/calculator";
import { formatPKR, toPaisa } from "@/lib/installment/money";
import { SUPPORTED_DURATIONS } from "@/lib/types/installment";

describe("Installment Calculation Engine (Exact Paisa Arithmetic)", () => {
  it("1. computes the default 20% down payment accurately", () => {
    const plan = calculateInstallmentPlan({
      installmentPrice: "100000.00",
      durationMonths: 12,
      startDate: "2026-01-15",
    });

    expect(plan.currency).toBe("PKR");
    expect(plan.downPaymentPct).toBe("20.00");
    expect(plan.downPaymentAmount).toBe("20000.00");
    expect(plan.financedAmount).toBe("80000.00");
    expect(plan.schedule).toHaveLength(12);
    expect(plan.scheduleTotal).toBe("80000.00");
  });

  it("2. supports every finalized duration (3, 6, 9, 12, 18, 24) and rejects others", () => {
    for (const duration of SUPPORTED_DURATIONS) {
      const plan = calculateInstallmentPlan({
        installmentPrice: "155000.55",
        downPaymentPct: 20,
        durationMonths: duration,
        startDate: "2026-02-01",
      });
      expect(plan.durationMonths).toBe(duration);
      expect(plan.schedule).toHaveLength(duration);

      const sumPaisa = plan.schedule.reduce((acc, s) => acc + s.amountDuePaisa, 0n);
      expect(sumPaisa).toBe(plan.financedPaisa);
      expect(plan.downPaymentPaisa + plan.financedPaisa).toBe(plan.installmentPricePaisa);
    }

    for (const bad of [0, 1, 2, 4, 5, 10, 15, 30, 36]) {
      expect(() =>
        calculateInstallmentPlan({
          installmentPrice: "100000",
          durationMonths: bad,
        })
      ).toThrow(/Unsupported duration/);
    }
  });

  it("3. handles tricky decimal rounding with zero floating-point drift", () => {
    // 100000.00 @ 20% = 20000.00 DP, 80000.00 financed / 3 = 26666.6666... -> 26666.67 reg, 26666.66 final
    const p1 = calculateInstallmentPlan({
      installmentPrice: "100000.00",
      downPaymentPct: 20,
      durationMonths: 3,
      startDate: "2026-01-01",
    });
    expect(p1.regularInstallmentAmount).toBe("26666.67");
    expect(p1.finalInstallmentAmount).toBe("26666.66");
    expect(p1.roundingAdjustment).toBe("-0.01");
    expect(p1.scheduleTotal).toBe("80000.00");

    // 125000.00 @ 20% = 25000.00 DP, 100000.00 financed / 3 = 33333.3333... -> 33333.33 reg, 33333.34 final
    const p2 = calculateInstallmentPlan({
      installmentPrice: "125000.00",
      downPaymentPct: 20,
      durationMonths: 3,
      startDate: "2026-01-01",
    });
    expect(p2.regularInstallmentAmount).toBe("33333.33");
    expect(p2.finalInstallmentAmount).toBe("33333.34");
    expect(p2.roundingAdjustment).toBe("0.01");
    expect(p2.scheduleTotal).toBe("100000.00");

    // Half-up down payment rounding: 100.03 * 20% = 20.006 -> 20.01
    const p3 = calculateInstallmentPlan({
      installmentPrice: "100.03",
      downPaymentPct: 20,
      durationMonths: 6,
      startDate: "2026-01-01",
    });
    expect(p3.downPaymentAmount).toBe("20.01");
    expect(p3.financedAmount).toBe("80.02");
    expect(p3.scheduleTotal).toBe("80.02");

    // Tiny sub-rupee edge case: 0.05 financed over 6 months (5 paisa < 6 installments)
    const p4 = calculateInstallmentPlan({
      installmentPrice: "0.05",
      downPaymentPct: 0,
      durationMonths: 6,
      startDate: "2026-01-01",
    });
    expect(p4.finalInstallmentPaisa).toBeGreaterThanOrEqual(0n);
    expect(p4.scheduleTotal).toBe("0.05");

    // 0.07 financed over 6 months -> all installments strictly positive
    const p5 = calculateInstallmentPlan({
      installmentPrice: "0.07",
      downPaymentPct: 0,
      durationMonths: 6,
      startDate: "2026-01-01",
    });
    expect(p5.finalInstallmentPaisa).toBeGreaterThan(0n);
    expect(p5.scheduleTotal).toBe("0.07");

    // Reject > 2 decimal places
    expect(() => toPaisa("123.456")).toThrow();
    expect(formatPKR("149999.90")).toBe("PKR 149,999.90");
  });

  it("4. adjusts final installment across randomized amounts so sum === financed exactly", () => {
    const prices = ["19999.99", "45321.47", "89750.33", "249999.95", "1234567.89"];
    const pcts = [0, 10, 12.5, 20, 25.75, 33.33, 50];
    for (const price of prices) {
      for (const pct of pcts) {
        for (const duration of SUPPORTED_DURATIONS) {
          const plan = calculateInstallmentPlan({
            installmentPrice: price,
            downPaymentPct: pct,
            durationMonths: duration,
            startDate: "2026-03-15",
          });
          const sum = plan.schedule.reduce((acc, s) => acc + s.amountDuePaisa, 0n);
          expect(sum).toBe(plan.financedPaisa);
          expect(plan.schedule[plan.schedule.length - 1]?.isFinalInstallment).toBe(true);
          expect(plan.schedule[plan.schedule.length - 1]?.amountDuePaisa).toBe(
            plan.finalInstallmentPaisa
          );
        }
      }
    }
  });

  it("clamps month-end due dates cleanly (Jan 31 -> Feb 28)", () => {
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamped("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonthsClamped("2026-01-31", 3)).toBe("2026-04-30");
    // Leap year check
    expect(addMonthsClamped("2024-01-31", 1)).toBe("2024-02-29");
  });

  it("previews FIFO partial, advance, and settlement quote accurately", () => {
    const schedules = [
      { id: "s1", installment_number: 1, due_date: "2026-01-10", remaining_amount: "10000.00", status: "overdue" as const },
      { id: "s2", installment_number: 2, due_date: "2026-02-10", remaining_amount: "10000.00", status: "pending" as const },
      { id: "s3", installment_number: 3, due_date: "2026-03-10", remaining_amount: "10000.00", status: "pending" as const },
    ];

    const partial = previewPaymentAllocation(schedules, "4000.00", "2026-01-20");
    expect(partial.classification).toBe("installment");
    expect(partial.allocations).toHaveLength(1);
    expect(partial.allocations[0]?.newRemaining).toBe("6000.00");
    expect(partial.allocations[0]?.newStatus).toBe("overdue");

    const advance = previewPaymentAllocation(
      [
        { id: "s2", installment_number: 2, due_date: "2026-02-10", remaining_amount: "10000.00", status: "pending" as const },
        { id: "s3", installment_number: 3, due_date: "2026-03-10", remaining_amount: "10000.00", status: "pending" as const },
      ],
      "15000.00",
      "2026-01-20"
    );
    expect(advance.classification).toBe("advance");
    expect(advance.allocations).toHaveLength(2);
    expect(advance.allocations[0]?.allocatedAmount).toBe("10000.00");
    expect(advance.allocations[1]?.allocatedAmount).toBe("5000.00");

    const quote = calculateEarlySettlementQuote(schedules, "2026-01-20");
    expect(quote.totalRemainingAmount).toBe("30000.00");
    expect(quote.overdueInstallmentCount).toBe(1);
    expect(quote.overdueAmount).toBe("10000.00");
    expect(quote.futureInstallmentCount).toBe(2);
    expect(quote.futureAmount).toBe("20000.00");
  });
});
