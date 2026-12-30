import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api/http";
import {
  getPaymentWhatsAppPreview,
  sendPaymentWhatsAppReceipt,
} from "@/lib/whatsapp/service";

const sendWhatsAppSchema = z.object({
  phoneOverride: z.string().trim().max(30).optional().nullable(),
  sentByEmployeeId: z.string().uuid().optional().nullable(),
  forceManualLink: z.boolean().optional().default(false),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const phoneOverride = searchParams.get("phone") ?? undefined;
    const preview = await getPaymentWhatsAppPreview(id, phoneOverride);
    return NextResponse.json({ data: preview });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const parsed = sendWhatsAppSchema.parse(body);
    const result = await sendPaymentWhatsAppReceipt(id, {
      phoneOverride: parsed.phoneOverride ?? undefined,
      sentByEmployeeId: parsed.sentByEmployeeId ?? undefined,
      forceManualLink: parsed.forceManualLink,
    });
    return NextResponse.json({ data: result });
  } catch (error) {
    return handleApiError(error);
  }
}
