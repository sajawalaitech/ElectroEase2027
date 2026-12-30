import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";
import { parseNAWorkbook } from "@/lib/na/excel-parser";

export async function POST(req: Request) {
  const auth = await requireNaApiAuth(["admin"]);
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Please attach an Excel (.xlsx) file." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const preview = parseNAWorkbook(Buffer.from(arrayBuffer), file.name);

    // Check against already existing customers in DB to detect duplicates
    const { data: existingCusts } = await auth.ctx.supabase
      .from("na_customers")
      .select("serial_number, customer_code")
      .eq("is_deleted", false);

    const existingSerials = new Set((existingCusts ?? []).map((c) => c.serial_number));
    const existingCodes = new Set((existingCusts ?? []).map((c) => c.customer_code));

    let alreadyExistsCount = 0;
    for (const c of preview.customers) {
      if (existingSerials.has(c.serialNumber) || existingCodes.has(c.customerCode)) {
        alreadyExistsCount += 1;
        preview.issues.push({
          sheet: "Customers Data",
          row: c.rowNumber,
          field: "Duplicate in DB",
          severity: "warning",
          message: `S.No ${c.serialNumber} (${c.customerCode}) already exists in database and will be skipped on import.`,
        });
      }
    }

    preview.summary.warningCount = preview.issues.filter(
      (i) => i.severity === "warning"
    ).length;

    return NextResponse.json({
      preview,
      alreadyExistsCount,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to parse workbook." },
      { status: 400 }
    );
  }
}
