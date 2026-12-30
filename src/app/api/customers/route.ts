import { NextResponse } from "next/server";
import { createCustomer, listCustomers } from "@/lib/services/installment-service";
import { createCustomerSchema } from "@/lib/validation/schemas";
import { handleApiError } from "@/lib/api/http";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const verifiedOnly = searchParams.get("verifiedOnly") === "true";
    const data = await listCustomers(verifiedOnly);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createCustomerSchema.parse(body);
    const data = await createCustomer(parsed);
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
