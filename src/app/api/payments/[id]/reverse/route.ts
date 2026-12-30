import { NextResponse } from "next/server";
import { reversePayment } from "@/lib/services/installment-service";
import { reversePaymentSchema } from "@/lib/validation/schemas";
import { handleApiError } from "@/lib/api/http";
import { tryAutoSendPaymentWhatsApp } from "@/lib/whatsapp/service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = reversePaymentSchema.parse(body);
    const data = (await reversePayment(id, parsed)) as Record<string, unknown>;
    const whatsapp =
      typeof data?.reversal_payment_id === "string"
        ? await tryAutoSendPaymentWhatsApp(
            data.reversal_payment_id,
            parsed.actorEmployeeId
          )
        : null;
    return NextResponse.json({ data: { ...data, whatsapp } });
  } catch (error) {
    return handleApiError(error);
  }
}
