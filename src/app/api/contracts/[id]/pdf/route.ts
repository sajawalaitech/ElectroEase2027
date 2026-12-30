import { NextResponse } from "next/server";
import { getContractDetail } from "@/lib/services/installment-service";
import { generateContractAgreementPdf } from "@/lib/pdf/generator";
import { handleApiError } from "@/lib/api/http";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const contract = await getContractDetail(id);
    const pdfBytes = await generateContractAgreementPdf(contract);

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${contract.contract_number}-agreement.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
