import { NextResponse } from "next/server";
import { settleContractEarly } from "@/lib/services/installment-service";
import { earlySettlementSchema } from "@/lib/validation/schemas";
import { handleApiError } from "@/lib/api/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = earlySettlementSchema.parse(body);
    const data = await settleContractEarly(id, parsed);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
