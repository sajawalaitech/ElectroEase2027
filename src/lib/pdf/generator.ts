import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatPKR } from "@/lib/installment/money";
import { getCompanyInfo } from "@/lib/supabase/config";
import type { ContractDetail, InstallmentPayment } from "@/lib/types/installment";

const PAGE_WIDTH = 595.28; // A4 portrait width (pt)
const PAGE_HEIGHT = 841.89; // A4 portrait height (pt)
const MARGIN = 44;

const COLORS = {
  ink: rgb(0.08, 0.11, 0.16),
  slate: rgb(0.35, 0.41, 0.49),
  muted: rgb(0.55, 0.6, 0.67),
  brand: rgb(0.05, 0.36, 0.44),
  brandLight: rgb(0.93, 0.97, 0.98),
  border: rgb(0.84, 0.87, 0.9),
  rowAlt: rgb(0.97, 0.98, 0.99),
  danger: rgb(0.72, 0.14, 0.14),
  success: rgb(0.08, 0.47, 0.28),
  white: rgb(1, 1, 1),
};

function drawHeader(
  page: PDFPage,
  fontBold: PDFFont,
  fontRegular: PDFFont,
  title: string,
  subtitle: string
): number {
  const company = getCompanyInfo();

  page.drawRectangle({
    x: 0,
    y: PAGE_HEIGHT - 96,
    width: PAGE_WIDTH,
    height: 96,
    color: COLORS.brand,
  });

  page.drawText(company.name, {
    x: MARGIN,
    y: PAGE_HEIGHT - 36,
    size: 16,
    font: fontBold,
    color: COLORS.white,
  });

  page.drawText(`${company.address}  |  ${company.phone}  |  NTN: ${company.ntn}`, {
    x: MARGIN,
    y: PAGE_HEIGHT - 54,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.86, 0.94, 0.96),
  });

  page.drawText(title, {
    x: MARGIN,
    y: PAGE_HEIGHT - 78,
    size: 12.5,
    font: fontBold,
    color: COLORS.white,
  });

  const subWidth = fontRegular.widthOfTextAtSize(subtitle, 9);
  page.drawText(subtitle, {
    x: PAGE_WIDTH - MARGIN - subWidth,
    y: PAGE_HEIGHT - 77,
    size: 9,
    font: fontRegular,
    color: rgb(0.9, 0.96, 0.97),
  });

  return PAGE_HEIGHT - 118;
}

function drawFooter(
  page: PDFPage,
  fontRegular: PDFFont,
  pageNumber: number,
  totalPages: number,
  note: string
) {
  page.drawLine({
    start: { x: MARGIN, y: 42 },
    end: { x: PAGE_WIDTH - MARGIN, y: 42 },
    thickness: 0.6,
    color: COLORS.border,
  });
  page.drawText(note, {
    x: MARGIN,
    y: 28,
    size: 7.5,
    font: fontRegular,
    color: COLORS.muted,
  });
  const pgText = `Page ${pageNumber} of ${totalPages}`;
  const pgWidth = fontRegular.widthOfTextAtSize(pgText, 7.5);
  page.drawText(pgText, {
    x: PAGE_WIDTH - MARGIN - pgWidth,
    y: 28,
    size: 7.5,
    font: fontRegular,
    color: COLORS.muted,
  });
}

function drawKeyValueRow(
  page: PDFPage,
  fontBold: PDFFont,
  fontRegular: PDFFont,
  x: number,
  y: number,
  label: string,
  value: string,
  valueX: number,
  size = 9
) {
  page.drawText(label, { x, y, size, font: fontRegular, color: COLORS.slate });
  page.drawText(value, { x: valueX, y, size, font: fontBold, color: COLORS.ink });
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(0, maxLen - 3))}...`;
}

/**
 * Generate an official Installment Sale Agreement & Sales Invoice PDF.
 */
export async function generateContractAgreementPdf(
  contract: ContractDetail
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pages: PDFPage[] = [];
  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  pages.push(page);

  let y = drawHeader(
    page,
    fontBold,
    fontRegular,
    "INSTALLMENT SALE AGREEMENT & SALES INVOICE",
    `Ref: ${contract.contract_number}`
  );

  // Meta banner
  const colW = (PAGE_WIDTH - MARGIN * 2 - 16) / 2;
  page.drawRectangle({
    x: MARGIN,
    y: y - 76,
    width: colW,
    height: 76,
    color: COLORS.brandLight,
    borderColor: COLORS.border,
    borderWidth: 0.8,
  });
  page.drawText("CONTRACT & INVOICE DETAILS", {
    x: MARGIN + 10,
    y: y - 16,
    size: 8,
    font: fontBold,
    color: COLORS.brand,
  });
  drawKeyValueRow(page, fontBold, fontRegular, MARGIN + 10, y - 32, "Contract No:", contract.contract_number, MARGIN + 88);
  drawKeyValueRow(page, fontBold, fontRegular, MARGIN + 10, y - 46, "Invoice No:", contract.invoice_number, MARGIN + 88);
  drawKeyValueRow(page, fontBold, fontRegular, MARGIN + 10, y - 60, "Start / Status:", `${contract.start_date} (${contract.status.toUpperCase()})`, MARGIN + 88);

  const rightX = MARGIN + colW + 16;
  page.drawRectangle({
    x: rightX,
    y: y - 76,
    width: colW,
    height: 76,
    color: COLORS.rowAlt,
    borderColor: COLORS.border,
    borderWidth: 0.8,
  });
  page.drawText("VERIFIED CUSTOMER", {
    x: rightX + 10,
    y: y - 16,
    size: 8,
    font: fontBold,
    color: COLORS.brand,
  });
  const cust = contract.customer;
  drawKeyValueRow(page, fontBold, fontRegular, rightX + 10, y - 32, "Name:", truncateText(cust?.full_name || "N/A", 28), rightX + 68);
  drawKeyValueRow(page, fontBold, fontRegular, rightX + 10, y - 46, "CNIC:", cust?.cnic || "N/A", rightX + 68);
  drawKeyValueRow(page, fontBold, fontRegular, rightX + 10, y - 60, "Phone:", `${cust?.phone || "N/A"} (${cust?.city || ""})`, rightX + 68);

  y -= 98;

  // Product & Pricing Snapshot Box
  page.drawText("PRODUCT & FIXED PRICING SNAPSHOT (PKR)", {
    x: MARGIN,
    y,
    size: 9.5,
    font: fontBold,
    color: COLORS.brand,
  });
  y -= 8;

  page.drawRectangle({
    x: MARGIN,
    y: y - 102,
    width: PAGE_WIDTH - MARGIN * 2,
    height: 102,
    borderColor: COLORS.border,
    borderWidth: 0.8,
  });

  drawKeyValueRow(
    page,
    fontBold,
    fontRegular,
    MARGIN + 12,
    y - 20,
    "Product:",
    truncateText(`${contract.product_name_snapshot} (${contract.product_sku_snapshot})`, 52),
    MARGIN + 150
  );
  drawKeyValueRow(
    page,
    fontBold,
    fontRegular,
    MARGIN + 12,
    y - 36,
    "Cash Price (Snapshot):",
    formatPKR(contract.cash_price_snapshot),
    MARGIN + 150
  );
  drawKeyValueRow(
    page,
    fontBold,
    fontRegular,
    MARGIN + 12,
    y - 52,
    "Fixed Installment Price:",
    formatPKR(contract.installment_price_snapshot),
    MARGIN + 150
  );
  drawKeyValueRow(
    page,
    fontBold,
    fontRegular,
    MARGIN + 12,
    y - 68,
    `Down Payment (${contract.down_payment_pct}%):`,
    formatPKR(contract.down_payment_amount),
    MARGIN + 150
  );
  drawKeyValueRow(
    page,
    fontBold,
    fontRegular,
    MARGIN + 12,
    y - 84,
    "Financed Balance:",
    formatPKR(contract.financed_amount),
    MARGIN + 150
  );

  const rightStatX = PAGE_WIDTH / 2 + 24;
  drawKeyValueRow(page, fontBold, fontRegular, rightStatX, y - 36, "Duration:", `${contract.duration_months} Months`, rightStatX + 108);
  drawKeyValueRow(page, fontBold, fontRegular, rightStatX, y - 52, "Regular Installment:", formatPKR(contract.regular_installment_amount), rightStatX + 108);
  drawKeyValueRow(page, fontBold, fontRegular, rightStatX, y - 68, "Final Installment:", formatPKR(contract.final_installment_amount), rightStatX + 108);
  drawKeyValueRow(page, fontBold, fontRegular, rightStatX, y - 84, "Maturity Date:", contract.maturity_date, rightStatX + 108);

  y -= 124;

  // Schedule Table Header
  page.drawText("PAYMENT SCHEDULE", {
    x: MARGIN,
    y,
    size: 9.5,
    font: fontBold,
    color: COLORS.brand,
  });
  y -= 14;

  const drawTableHeader = (targetPage: PDFPage, startY: number): number => {
    targetPage.drawRectangle({
      x: MARGIN,
      y: startY - 20,
      width: PAGE_WIDTH - MARGIN * 2,
      height: 20,
      color: COLORS.ink,
    });
    const cols = [
      { label: "#", x: MARGIN + 8 },
      { label: "Due Date", x: MARGIN + 46 },
      { label: "Amount Due", x: MARGIN + 150 },
      { label: "Amount Paid", x: MARGIN + 255 },
      { label: "Remaining", x: MARGIN + 355 },
      { label: "Status", x: MARGIN + 448 },
    ];
    for (const c of cols) {
      targetPage.drawText(c.label, {
        x: c.x,
        y: startY - 14,
        size: 8.5,
        font: fontBold,
        color: COLORS.white,
      });
    }
    return startY - 20;
  };

  y = drawTableHeader(page, y);

  const rowH = 18;
  contract.schedules.forEach((sched, idx) => {
    if (y - rowH < 96) {
      page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      pages.push(page);
      y = drawHeader(
        page,
        fontBold,
        fontRegular,
        "INSTALLMENT SCHEDULE (CONTINUED)",
        `Ref: ${contract.contract_number}`
      );
      y = drawTableHeader(page, y);
    }

    if (idx % 2 === 1) {
      page.drawRectangle({
        x: MARGIN,
        y: y - rowH,
        width: PAGE_WIDTH - MARGIN * 2,
        height: rowH,
        color: COLORS.rowAlt,
      });
    }

    page.drawLine({
      start: { x: MARGIN, y: y - rowH },
      end: { x: PAGE_WIDTH - MARGIN, y: y - rowH },
      thickness: 0.4,
      color: COLORS.border,
    });

    const label = sched.is_final_installment ? `${sched.installment_number}*` : `${sched.installment_number}`;
    page.drawText(label, { x: MARGIN + 8, y: y - 12.5, size: 8.2, font: fontBold, color: COLORS.ink });
    page.drawText(sched.due_date, { x: MARGIN + 46, y: y - 12.5, size: 8.2, font: fontRegular, color: COLORS.ink });
    page.drawText(formatPKR(sched.amount_due), { x: MARGIN + 150, y: y - 12.5, size: 8.2, font: fontRegular, color: COLORS.ink });
    page.drawText(formatPKR(sched.amount_paid), { x: MARGIN + 255, y: y - 12.5, size: 8.2, font: fontRegular, color: COLORS.ink });
    page.drawText(formatPKR(sched.remaining_amount), { x: MARGIN + 355, y: y - 12.5, size: 8.2, font: fontRegular, color: COLORS.ink });

    const statusColor =
      sched.status === "overdue"
        ? COLORS.danger
        : sched.status === "paid" || sched.status === "settled"
          ? COLORS.success
          : COLORS.slate;
    page.drawText(sched.status.toUpperCase(), {
      x: MARGIN + 448,
      y: y - 12.5,
      size: 7.8,
      font: fontBold,
      color: statusColor,
    });

    y -= rowH;
  });

  y -= 14;
  page.drawText(
    "* Final installment includes exact paisa rounding adjustment so schedule sum equals the financed amount.",
    { x: MARGIN, y, size: 7.6, font: fontRegular, color: COLORS.muted }
  );

  // Terms & Signatures (push to new page if needed)
  if (y < 170) {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pages.push(page);
    y = drawHeader(page, fontBold, fontRegular, "AGREEMENT TERMS & SIGNATURES", `Ref: ${contract.contract_number}`);
  } else {
    y -= 26;
  }

  page.drawText("TERMS & CONDITIONS", { x: MARGIN, y, size: 9, font: fontBold, color: COLORS.brand });
  y -= 14;
  const terms = [
    "1. This agreement uses a fixed installment selling price locked at contract creation. Future product price changes do not alter this contract.",
    "2. Payments are allocated strictly in FIFO order starting from the oldest overdue/pending installment unless explicitly specified.",
    "3. Confirmed financial transactions are immutable. Corrections or refunds are issued solely via linked reversal/refund vouchers.",
    "4. Early settlement clears the exact remaining financed balance with zero unapproved surcharges.",
    "5. Customer agrees to notify ElectroEase ERP promptly of any address or contact change until full title transfer.",
  ];
  for (const term of terms) {
    page.drawText(term, { x: MARGIN, y, size: 7.8, font: fontRegular, color: COLORS.slate });
    y -= 12;
  }

  y -= 28;
  const sigY = Math.max(y, 88);
  page.drawLine({ start: { x: MARGIN, y: sigY }, end: { x: MARGIN + 180, y: sigY }, thickness: 0.7, color: COLORS.ink });
  page.drawText("Customer Signature & Thumbprint", { x: MARGIN, y: sigY - 12, size: 8, font: fontRegular, color: COLORS.slate });
  page.drawText(cust?.full_name || "", { x: MARGIN, y: sigY - 23, size: 7.6, font: fontBold, color: COLORS.ink });

  const empSigX = PAGE_WIDTH - MARGIN - 180;
  page.drawLine({ start: { x: empSigX, y: sigY }, end: { x: PAGE_WIDTH - MARGIN, y: sigY }, thickness: 0.7, color: COLORS.ink });
  page.drawText("Authorized Representative", { x: empSigX, y: sigY - 12, size: 8, font: fontRegular, color: COLORS.slate });
  page.drawText(contract.sales_employee?.full_name || "ElectroEase ERP", { x: empSigX, y: sigY - 23, size: 7.6, font: fontBold, color: COLORS.ink });

  pages.forEach((p, i) =>
    drawFooter(
      p,
      fontRegular,
      i + 1,
      pages.length,
      `Generated by ElectroEase ERP  |  Contract ${contract.contract_number}  |  Invoice ${contract.invoice_number}`
    )
  );

  return doc.save();
}

/**
 * Generate an official Payment Receipt (or Reversal/Refund Voucher) PDF.
 */
export async function generatePaymentReceiptPdf(
  payment: InstallmentPayment,
  remainingBalance?: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

  const isReversal = payment.payment_type === "reversal" || payment.payment_type === "refund";
  const title = isReversal
    ? payment.payment_type === "refund"
      ? "OFFICIAL REFUND VOUCHER"
      : "PAYMENT REVERSAL VOUCHER"
    : "OFFICIAL PAYMENT RECEIPT";

  let y = drawHeader(page, fontBold, fontRegular, title, `Receipt: ${payment.receipt_number}`);

  // Highlight amount card
  page.drawRectangle({
    x: MARGIN,
    y: y - 58,
    width: PAGE_WIDTH - MARGIN * 2,
    height: 58,
    color: isReversal ? rgb(0.99, 0.94, 0.94) : COLORS.brandLight,
    borderColor: isReversal ? COLORS.danger : COLORS.brand,
    borderWidth: 1,
  });

  page.drawText(isReversal ? "AMOUNT REVERSED / REFUNDED" : "AMOUNT RECEIVED", {
    x: MARGIN + 16,
    y: y - 20,
    size: 8.5,
    font: fontBold,
    color: isReversal ? COLORS.danger : COLORS.brand,
  });
  page.drawText(formatPKR(payment.amount), {
    x: MARGIN + 16,
    y: y - 44,
    size: 20,
    font: fontBold,
    color: isReversal ? COLORS.danger : COLORS.ink,
  });

  const statusLabel = payment.status.toUpperCase();
  const statusW = fontBold.widthOfTextAtSize(statusLabel, 10);
  page.drawText(statusLabel, {
    x: PAGE_WIDTH - MARGIN - 16 - statusW,
    y: y - 34,
    size: 10,
    font: fontBold,
    color: payment.status === "reversed" ? COLORS.danger : COLORS.success,
  });

  y -= 82;

  // Details block
  const detailRows: Array<[string, string]> = [
    ["Receipt Number:", payment.receipt_number],
    ["Payment Reference:", payment.payment_reference],
    ["Payment Type:", payment.payment_type.replaceAll("_", " ").toUpperCase()],
    ["Payment Method:", payment.payment_method.replaceAll("_", " ").toUpperCase()],
    ["Date / Time:", new Date(payment.paid_at).toISOString().replace("T", " ").slice(0, 19) + " UTC"],
    ["Contract Number:", payment.contract?.contract_number || payment.contract_id],
    ["Product:", truncateText(payment.contract?.product_name_snapshot || "N/A", 48)],
    ["Customer:", `${payment.customer?.full_name || "N/A"} (${payment.customer?.cnic || "N/A"})`],
    ["Processed By:", payment.received_by?.full_name || payment.received_by_employee_id],
  ];

  if (remainingBalance !== undefined) {
    detailRows.push(["Remaining Contract Balance:", formatPKR(remainingBalance)]);
  }
  if (payment.reversal_reason) {
    detailRows.push(["Reversal / Refund Reason:", truncateText(payment.reversal_reason, 56)]);
  }

  for (const [label, value] of detailRows) {
    drawKeyValueRow(page, fontBold, fontRegular, MARGIN, y, label, value, MARGIN + 168, 9.2);
    y -= 20;
    page.drawLine({
      start: { x: MARGIN, y: y + 12 },
      end: { x: PAGE_WIDTH - MARGIN, y: y + 12 },
      thickness: 0.4,
      color: COLORS.border,
    });
  }

  // Allocation breakdown
  if (payment.allocations && payment.allocations.length > 0) {
    y -= 14;
    page.drawText("INSTALLMENT ALLOCATION BREAKDOWN", {
      x: MARGIN,
      y,
      size: 9.5,
      font: fontBold,
      color: COLORS.brand,
    });
    y -= 16;

    page.drawRectangle({
      x: MARGIN,
      y: y - 20,
      width: PAGE_WIDTH - MARGIN * 2,
      height: 20,
      color: COLORS.ink,
    });
    page.drawText("Installment #", { x: MARGIN + 10, y: y - 14, size: 8.5, font: fontBold, color: COLORS.white });
    page.drawText("Due Date", { x: MARGIN + 120, y: y - 14, size: 8.5, font: fontBold, color: COLORS.white });
    page.drawText("Type", { x: MARGIN + 240, y: y - 14, size: 8.5, font: fontBold, color: COLORS.white });
    page.drawText("Allocated Amount", { x: MARGIN + 360, y: y - 14, size: 8.5, font: fontBold, color: COLORS.white });
    y -= 20;

    for (const alloc of payment.allocations) {
      if (y < 90) break;
      page.drawLine({
        start: { x: MARGIN, y: y - 18 },
        end: { x: PAGE_WIDTH - MARGIN, y: y - 18 },
        thickness: 0.4,
        color: COLORS.border,
      });
      page.drawText(`#${alloc.schedule?.installment_number ?? "-"}`, { x: MARGIN + 10, y: y - 12.5, size: 8.5, font: fontBold, color: COLORS.ink });
      page.drawText(alloc.schedule?.due_date ?? "-", { x: MARGIN + 120, y: y - 12.5, size: 8.5, font: fontRegular, color: COLORS.ink });
      page.drawText(alloc.allocation_type.toUpperCase(), { x: MARGIN + 240, y: y - 12.5, size: 8.5, font: fontRegular, color: COLORS.slate });
      page.drawText(formatPKR(alloc.allocated_amount), { x: MARGIN + 360, y: y - 12.5, size: 8.5, font: fontBold, color: COLORS.ink });
      y -= 18;
    }
  }

  y -= 48;
  page.drawText(
    "This is a computer-generated immutable financial record from ElectroEase ERP.",
    { x: MARGIN, y: Math.max(y, 110), size: 8.5, font: fontRegular, color: COLORS.slate }
  );

  drawFooter(
    page,
    fontRegular,
    1,
    1,
    `ElectroEase ERP  |  Receipt ${payment.receipt_number}  |  Ledger Ref ${payment.payment_reference}`
  );

  return doc.save();
}
