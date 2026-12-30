import { NextResponse } from "next/server";
import { requireNaApiAuth } from "@/lib/supabase/auth-server";
import { parseNAWorkbook } from "@/lib/na/excel-parser";
import { generateSchedulePreview } from "@/lib/na/calculations";

export const maxDuration = 60;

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

    const skipErrors = formData.get("skip_errors") === "true";
    const buffer = Buffer.from(await file.arrayBuffer());
    const preview = parseNAWorkbook(buffer, file.name);

    if (preview.summary.errorCount > 0 && !skipErrors) {
      return NextResponse.json(
        {
          error: `Found ${preview.summary.errorCount} blocking errors. Fix them or confirm import skipping invalid payment cells.`,
          errorCount: preview.summary.errorCount,
        },
        { status: 400 }
      );
    }

    const { supabase, profile } = auth.ctx;

    // 1. Existing records to keep import idempotent
    const { data: existingCusts } = await supabase
      .from("na_customers")
      .select("serial_number, customer_code");
    const existingSerials = new Set((existingCusts ?? []).map((c) => c.serial_number));

    const newCustomers = preview.customers.filter(
      (c) => !existingSerials.has(c.serialNumber)
    );

    let customersImported = 0;
    let paymentsImported = 0;
    let expensesImported = 0;
    let stockImported = 0;

    // 2. Import Customers in chunks of 50
    const CHUNK = 50;
    for (let i = 0; i < newCustomers.length; i += CHUNK) {
      const slice = newCustomers.slice(i, i + CHUNK);

      const custRows = slice.map((c) => ({
        serial_number: c.serialNumber,
        customer_code: c.customerCode,
        legacy_customer_code: c.legacyCustomerCode,
        full_name: c.fullName,
        contact_raw: c.contactRaw || null,
        primary_phone: c.primaryPhone,
        issued_by: c.issuedBy || null,
        remarks: c.remarks || null,
        is_duplicate_code_flagged: c.isDuplicateCode,
      }));

      const { data: insertedCusts, error: cErr } = await supabase
        .from("na_customers")
        .insert(custRows)
        .select("id, serial_number");
      if (cErr) throw new Error(`Customer batch failed: ${cErr.message}`);

      const custIdBySerial = new Map<number, string>();
      for (const row of insertedCusts ?? []) {
        custIdBySerial.set(row.serial_number, row.id);
      }

      // Guarantors
      const guarantorRows: Array<Record<string, unknown>> = [];
      for (const c of slice) {
        const cid = custIdBySerial.get(c.serialNumber);
        if (!cid) continue;
        if (c.guarantor1) {
          guarantorRows.push({
            customer_id: cid,
            guarantor_order: 1,
            name: c.guarantor1,
            raw_text: c.guarantor1,
          });
        }
        if (c.guarantor2) {
          guarantorRows.push({
            customer_id: cid,
            guarantor_order: 2,
            name: c.guarantor2,
            raw_text: c.guarantor2,
          });
        }
      }
      if (guarantorRows.length > 0) {
        const { error: gErr } = await supabase
          .from("customer_guarantors")
          .insert(guarantorRows);
        if (gErr) throw new Error(`Guarantor batch failed: ${gErr.message}`);
      }

      // Sales
      const saleRows = slice.map((c) => ({
        customer_id: custIdBySerial.get(c.serialNumber)!,
        imei_last_4: c.imeiLast4 || null,
        product_name: c.productName,
        delivery_status: c.deliveryStatus,
        purchase_date: c.purchaseDate,
        salary_date: c.salaryDate,
        issued_by: c.issuedBy || null,
        cheque_taken: c.chequeTaken || "No",
        box_taken: c.boxTaken || "No",
        market_price: c.marketPrice,
        selling_price: c.sellingPrice,
        our_price: c.ourPrice,
        discount: c.discount,
        fine: c.fine,
        rt_adjustment: c.rtAdjustment,
        remarks: c.remarks || null,
        created_by: profile.id,
      }));

      const { data: insertedSales, error: sErr } = await supabase
        .from("sales")
        .insert(saleRows)
        .select("id, customer_id");
      if (sErr) throw new Error(`Sales batch failed: ${sErr.message}`);

      const saleIdByCustId = new Map<string, string>();
      for (const s of insertedSales ?? []) {
        saleIdByCustId.set(s.customer_id, s.id);
      }

      // Installment Plans
      const planRows = slice.map((c) => {
        const cid = custIdBySerial.get(c.serialNumber)!;
        const sid = saleIdByCustId.get(cid)!;
        const pY = c.purchaseDate ? Number(c.purchaseDate.slice(0, 4)) : 2025;
        const pM = c.purchaseDate ? Number(c.purchaseDate.slice(5, 7)) : 1;
        const startYear = pY + (c.startingMonth < pM ? 1 : 0);
        const remAfterDp = Math.max(0, c.sellingPrice - c.downPayment);
        const avg =
          c.numberOfInstallments > 0
            ? Math.round((remAfterDp / c.numberOfInstallments) * 100) / 100
            : 0;
        return {
          sale_id: sid,
          due_day: c.dueDay,
          starting_month: c.startingMonth,
          starting_year: startYear,
          start_date: `${startYear}-${String(c.startingMonth).padStart(2, "0")}-01`,
          number_of_installments: c.numberOfInstallments,
          total_amount: Math.max(0, c.sellingPrice + c.fine),
          down_payment: c.downPayment,
          remaining_after_dp: c.sellingPrice - c.downPayment,
          average_installment: avg,
          monthly_installment: c.monthlyInstallment,
          monthly_installment_spec: c.monthlyInstallmentSpec,
        };
      });

      const { data: insertedPlans, error: pErr } = await supabase
        .from("installment_plans")
        .insert(planRows)
        .select("id, sale_id");
      if (pErr) throw new Error(`Installment plans batch failed: ${pErr.message}`);

      const planIdBySaleId = new Map<string, string>();
      for (const p of insertedPlans ?? []) {
        planIdBySaleId.set(p.sale_id, p.id);
      }

      // Schedules & Payments
      const scheduleRows: Array<Record<string, unknown>> = [];
      const paymentRows: Array<Record<string, unknown>> = [];

      for (const c of slice) {
        const cid = custIdBySerial.get(c.serialNumber)!;
        const sid = saleIdByCustId.get(cid)!;
        const pid = planIdBySaleId.get(sid)!;

        // Payments (preserve DP + all historical installments verbatim!)
        if (c.downPayment > 0) {
          paymentRows.push({
            sale_id: sid,
            customer_id: cid,
            installment_number: 0,
            payment_date: c.purchaseDate || "2025-01-01",
            amount: c.downPayment,
            payment_type: "down_payment",
            payment_method: "cash",
            payment_reference: `IMP-DP-${c.serialNumber}`,
            remarks: "Imported from Excel",
            created_by: profile.id,
          });
        }
        for (const pay of c.installments) {
          paymentRows.push({
            sale_id: sid,
            customer_id: cid,
            installment_number: pay.installmentNumber,
            payment_date: pay.paymentDate,
            amount: pay.amount,
            payment_type: "installment",
            payment_method: "cash",
            payment_reference: `IMP-${c.serialNumber}-${pay.installmentNumber}`,
            remarks: "Imported from Excel",
            created_by: profile.id,
          });
        }

        // Generate schedules with matching FIFO paid amounts
        const financed = Math.max(
          0,
          c.sellingPrice + c.fine - c.downPayment - c.discount
        );
        const scheds = generateSchedulePreview({
          purchaseDate: c.purchaseDate || "2025-01-01",
          startingMonth: c.startingMonth,
          dueDay: c.dueDay,
          numberOfInstallments: c.numberOfInstallments,
          financedAmount: financed,
          monthlyInstallment: c.monthlyInstallment,
          monthlyInstallmentSpec: c.monthlyInstallmentSpec,
        });
        let instPaidPool = c.installments.reduce((s, p) => s + p.amount, 0);
        for (const sc of scheds) {
          const paidHere = Math.min(sc.amountDue, Math.max(0, instPaidPool));
          instPaidPool -= paidHere;
          const status =
            c.deliveryStatus === "cancelled"
              ? "cancelled"
              : paidHere >= sc.amountDue - 0.01
                ? "paid"
                : paidHere > 0
                  ? "partial"
                  : "pending";
          scheduleRows.push({
            plan_id: pid,
            sale_id: sid,
            installment_number: sc.installmentNumber,
            scheduled_due_date: sc.dueDate,
            amount_due: sc.amountDue,
            amount_paid: Math.round(paidHere * 100) / 100,
            status,
          });
        }
      }

      if (scheduleRows.length > 0) {
        const { error: scErr } = await supabase
          .from("na_installment_schedules")
          .insert(scheduleRows);
        if (scErr) throw new Error(`Schedules batch failed: ${scErr.message}`);
      }

      for (let pi = 0; pi < paymentRows.length; pi += 200) {
        const { error: payErr } = await supabase
          .from("payments")
          .insert(paymentRows.slice(pi, pi + 200));
        if (payErr) throw new Error(`Payments batch failed: ${payErr.message}`);
      }

      customersImported += slice.length;
      paymentsImported += paymentRows.length;
    }

    // 3. Import Expenses (idempotent per year+month+category+amount check only if year has no entries or replace option)
    const replaceExpenses = formData.get("replace_expenses") === "true";
    if (preview.expenses.length > 0) {
      const catNames = Array.from(new Set(preview.expenses.map((e) => e.categoryName)));
      const { data: existingCats } = await supabase
        .from("expense_categories")
        .select("id, name, sort_order");
      const catIdByName = new Map<string, string>();
      let maxOrder = 0;
      for (const ec of existingCats ?? []) {
        catIdByName.set(ec.name.toLowerCase(), ec.id);
        if (ec.sort_order > maxOrder) maxOrder = ec.sort_order;
      }

      for (const name of catNames) {
        if (!catIdByName.has(name.toLowerCase())) {
          maxOrder += 1;
          const { data: created } = await supabase
            .from("expense_categories")
            .insert({ name, sort_order: maxOrder })
            .select("id, name")
            .single();
          if (created) catIdByName.set(created.name.toLowerCase(), created.id);
        }
      }

      const expYears = Array.from(new Set(preview.expenses.map((e) => e.year)));
      if (replaceExpenses) {
        for (const y of expYears) {
          await supabase.from("expenses").delete().eq("year", y);
        }
      }

      const { data: existingExps } = await supabase
        .from("expenses")
        .select("year, month, category_id, amount")
        .in("year", expYears);
      const expKeySet = new Set(
        (existingExps ?? []).map(
          (e) => `${e.year}-${e.month}-${e.category_id}-${Number(e.amount)}`
        )
      );

      const expToInsert = preview.expenses
        .map((e) => {
          const cid = catIdByName.get(e.categoryName.toLowerCase());
          if (!cid) return null;
          const key = `${e.year}-${e.month}-${cid}-${e.amount}`;
          if (expKeySet.has(key)) return null;
          expKeySet.add(key);
          return {
            year: e.year,
            month: e.month,
            category_id: cid,
            amount: e.amount,
            remarks: e.remarks,
            created_by: profile.id,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      for (let ei = 0; ei < expToInsert.length; ei += 200) {
        const { error: eErr } = await supabase
          .from("expenses")
          .insert(expToInsert.slice(ei, ei + 200));
        if (eErr) throw new Error(`Expenses batch failed: ${eErr.message}`);
      }
      expensesImported = expToInsert.length;
    }

    // 4. Import Stock
    if (preview.stock.length > 0) {
      const { data: existingStock } = await supabase
        .from("inventory")
        .select("serial_number");
      const existingStockSerials = new Set(
        (existingStock ?? []).map((s) => s.serial_number)
      );
      const stockToInsert = preview.stock
        .filter((s) => !existingStockSerials.has(s.serialNumber))
        .map((s) => ({
          serial_number: s.serialNumber,
          brand: s.brand,
          model: s.model,
          ram: s.ram,
          storage: s.storage,
          quantity: s.quantity,
          price: s.price,
        }));
      if (stockToInsert.length > 0) {
        const { error: stErr } = await supabase.from("inventory").insert(stockToInsert);
        if (stErr) throw new Error(`Stock batch failed: ${stErr.message}`);
        stockImported = stockToInsert.length;
      }
    }

    // Log import batch & audit
    const batchSummary = {
      ...preview.summary,
      customersImported,
      paymentsImported,
      expensesImported,
      stockImported,
      skippedExistingCustomers: preview.customers.length - newCustomers.length,
    };

    await supabase.from("import_batches").insert({
      filename: file.name,
      customers_imported: customersImported,
      payments_imported: paymentsImported,
      expenses_imported: expensesImported,
      stock_imported: stockImported,
      warnings_count: preview.summary.warningCount,
      errors_count: preview.summary.errorCount,
      summary: batchSummary,
      imported_by: profile.id,
    });

    await supabase.from("na_audit_logs").insert({
      entity_type: "excel_import",
      entity_id: file.name,
      action: "workbook_imported",
      actor_user_id: profile.id,
      actor_email: profile.email,
      after_state: batchSummary,
    });

    return NextResponse.json({ summary: batchSummary }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Excel import failed." },
      { status: 500 }
    );
  }
}
