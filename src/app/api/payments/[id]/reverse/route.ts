import { NextResponse } from "next/server";
import { reversePayment } from "@/lib/services/installment-service";
import { reversePaymentSchema } from "@/lib/validation/schemas";
import { handleApiError } from "@/lib/api/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = reversePaymentSchema.parse(body);
    const data = await reversePayment(id, parsed);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
