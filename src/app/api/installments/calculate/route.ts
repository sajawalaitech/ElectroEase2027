import { NextResponse } from "next/server";
import { calculateInstallmentPlan } from "@/lib/installment/calculator";
import { calculateRequestSchema } from "@/lib/validation/schemas";
import { handleApiError } from "@/lib/api/http";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = calculateRequestSchema.parse(body);
    const plan = calculateInstallmentPlan(parsed);

    // Serialize BigInt fields to strings for JSON transport
    return NextResponse.json({
      currency: plan.currency,
      installmentPrice: plan.installmentPrice,
      downPaymentPct: plan.downPaymentPct,
      downPaymentAmount: plan.downPaymentAmount,
      financedAmount: plan.financedAmount,
      durationMonths: plan.durationMonths,
      regularInstallmentAmount: plan.regularInstallmentAmount,
      finalInstallmentAmount: plan.finalInstallmentAmount,
      roundingAdjustment: plan.roundingAdjustment,
      scheduleTotal: plan.scheduleTotal,
      startDate: plan.startDate,
      firstDueDate: plan.firstDueDate,
      maturityDate: plan.maturityDate,
      schedule: plan.schedule.map((item) => ({
        installmentNumber: item.installmentNumber,
        dueDate: item.dueDate,
        amountDue: item.amountDue,
        isFinalInstallment: item.isFinalInstallment,
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
