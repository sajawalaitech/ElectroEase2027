import { NextResponse } from "next/server";
import { getReconciliationReport } from "@/lib/services/installment-service";
import { handleApiError } from "@/lib/api/http";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const contractId = searchParams.get("contractId") ?? undefined;
    const data = await getReconciliationReport(contractId);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
