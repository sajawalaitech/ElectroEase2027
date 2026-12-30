import { NextResponse } from "next/server";
import { listEmployees } from "@/lib/services/installment-service";
import { handleApiError } from "@/lib/api/http";

export async function GET() {
  try {
    const data = await listEmployees();
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
