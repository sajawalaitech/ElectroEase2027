import { NextResponse } from "next/server";
import { listPayments, recordPayment } from "@/lib/services/installment-service";
import { recordPaymentSchema } from "@/lib/validation/schemas";
import { handleApiError } from "@/lib/api/http";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const data = await listPayments({
      contractId: searchParams.get("contractId") ?? undefined,
      customerId: searchParams.get("customerId") ?? undefined,
      paymentType: searchParams.get("paymentType") ?? undefined,
      search: searchParams.get("search") ?? undefined,
    });
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = recordPaymentSchema.parse(body);
    const data = await recordPayment(parsed);
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
