import { NextResponse } from "next/server";
import { getContractDetail, getPaymentById } from "@/lib/services/installment-service";
import { generatePaymentReceiptPdf } from "@/lib/pdf/generator";
import { handleApiError } from "@/lib/api/http";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const payment = await getPaymentById(id);
    const contract = await getContractDetail(payment.contract_id).catch(() => null);
    const pdfBytes = await generatePaymentReceiptPdf(
      payment,
      contract?.remaining_balance
    );

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${payment.receipt_number}-receipt.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
