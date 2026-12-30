import { NextResponse } from "next/server";
import { updateProduct } from "@/lib/services/installment-service";
import { updateProductPriceSchema } from "@/lib/validation/schemas";
import { handleApiError } from "@/lib/api/http";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateProductPriceSchema.parse(body);
    const data = await updateProduct(id, parsed);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
