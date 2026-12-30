import { NextResponse } from "next/server";
import { runOverdueDetection } from "@/lib/services/installment-service";
import { handleApiError } from "@/lib/api/http";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const asOfDate =
      typeof body?.asOfDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.asOfDate)
        ? body.asOfDate
        : undefined;
    const data = await runOverdueDetection(asOfDate);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
