import { NextResponse } from "next/server";
import { getAuditLogs } from "@/lib/services/installment-service";
import { handleApiError } from "@/lib/api/http";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const entityId = searchParams.get("entityId") ?? undefined;
    const data = await getAuditLogs(entityId);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
