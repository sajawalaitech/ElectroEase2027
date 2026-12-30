import { NextResponse } from "next/server";
import { createProduct, listProducts } from "@/lib/services/installment-service";
import { createProductSchema } from "@/lib/validation/schemas";
import { handleApiError } from "@/lib/api/http";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const includeInactive = searchParams.get("includeInactive") === "true";
    const data = await listProducts(includeInactive);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createProductSchema.parse(body);
    const data = await createProduct(parsed);
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
