import { NextResponse } from "next/server";
import { cancelContract } from "@/lib/services/installment-service";
import { cancelContractSchema } from "@/lib/validation/schemas";
import { handleApiError } from "@/lib/api/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = cancelContractSchema.parse(body);
    const data = await cancelContract(id, parsed);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
