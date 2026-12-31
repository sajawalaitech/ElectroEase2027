import * as XLSX from "xlsx";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/**
 * Generate an Excel (.xlsx) Buffer from column definitions & row objects.
 */
export function buildExcelBuffer(
  sheetName: string,
  headers: Array<{ key: string; label: string; width?: number }>,
  rows: Array<Record<string, string | number | boolean | null | undefined>>
): Buffer {
  const aoa: unknown[][] = [headers.map((h) => h.label)];
  for (const r of rows) {
    aoa.push(headers.map((h) => r[h.key] ?? ""));
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = headers.map((h) => ({ wch: h.width ?? Math.max(14, h.label.length + 4) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/**
 * Clean tabular A4 landscape or portrait PDF report generator using pdf-lib.
 */
export async function buildTablePdfBytes(params: {
  title: string;
  subtitle?: string;
  columns: Array<{ key: string; label: string; width: number; align?: "left" | "right" }>;
  rows: Array<Record<string, string | number | null | undefined>>;
  summaryLine?: string;
  landscape?: boolean;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = params.landscape ? 841.89 : 595.28;
  const pageHeight = params.landscape ? 595.28 : 841.89;
  const margin = 36;
  const rowHeight = 17;
  const tableWidth = params.columns.reduce((acc, c) => acc + c.width, 0);
  const scale = tableWidth > pageWidth - margin * 2 ? (pageWidth - margin * 2) / tableWidth : 1;

  const sanitize = (s: unknown) =>
    String(s ?? "")
      .replace(/[^\x20-\x7E]/g, " ")
      .trim();

  const truncateToFit = (text: unknown, maxWidth: number, size: number, isBold = false) => {
    const f = isBold ? bold : font;
    let t = sanitize(text);
    if (f.widthOfTextAtSize(t, size) <= maxWidth) return t;
    while (t.length > 1 && f.widthOfTextAtSize(`${t}...`, size) > maxWidth) {
      t = t.slice(0, -1);
    }
    return `${t}...`;
  };

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const drawHeader = () => {
    // Dark Navy Banner
    page.drawRectangle({
      x: margin,
      y: y - 42,
      width: pageWidth - margin * 2,
      height: 42,
      color: rgb(0.059, 0.145, 0.251), // #0f2540
    });
    page.drawText(truncateToFit(`NA ELECTRONICS  |  ${params.title}`, pageWidth - margin * 2 - 20, 12, true), {
      x: margin + 12,
      y: y - 20,
      size: 12,
      font: bold,
      color: rgb(1, 1, 1),
    });
    const sub =
      params.subtitle ||
      `Generated ${new Date().toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} | Total rows: ${params.rows.length}`;
    page.drawText(truncateToFit(sub, pageWidth - margin * 2 - 20, 8), {
      x: margin + 12,
      y: y - 34,
      size: 8,
      font,
      color: rgb(0.82, 0.89, 0.98),
    });
    y -= 56;

    // Column Header Bar
    page.drawRectangle({
      x: margin,
      y: y - rowHeight,
      width: pageWidth - margin * 2,
      height: rowHeight,
      color: rgb(0.114, 0.306, 0.847), // #1d4ed8 royal blue
    });
    let x = margin + 4;
    for (const col of params.columns) {
      const cw = col.width * scale;
      const lbl = truncateToFit(col.label, cw - 6, 7.5, true);
      const tw = bold.widthOfTextAtSize(lbl, 7.5);
      const tx = col.align === "right" ? x + cw - tw - 6 : x;
      page.drawText(lbl, { x: tx, y: y - 12, size: 7.5, font: bold, color: rgb(1, 1, 1) });
      x += cw;
    }
    y -= rowHeight;
  };

  drawHeader();

  params.rows.forEach((row, idx) => {
    if (y - rowHeight < margin + 28) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
      drawHeader();
    }
    if (idx % 2 === 1) {
      page.drawRectangle({
        x: margin,
        y: y - rowHeight,
        width: pageWidth - margin * 2,
        height: rowHeight,
        color: rgb(0.955, 0.968, 0.985),
      });
    }
    let x = margin + 4;
    for (const col of params.columns) {
      const cw = col.width * scale;
      const val = truncateToFit(row[col.key], cw - 6, 7.2);
      const tw = font.widthOfTextAtSize(val, 7.2);
      const tx = col.align === "right" ? x + cw - tw - 6 : x;
      page.drawText(val, { x: tx, y: y - 11.5, size: 7.2, font, color: rgb(0.12, 0.16, 0.23) });
      x += cw;
    }
    page.drawLine({
      start: { x: margin, y: y - rowHeight },
      end: { x: pageWidth - margin, y: y - rowHeight },
      thickness: 0.4,
      color: rgb(0.87, 0.9, 0.94),
    });
    y -= rowHeight;
  });

  if (params.summaryLine) {
    if (y < margin + 30) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin - 10;
    }
    y -= 14;
    page.drawText(truncateToFit(params.summaryLine, pageWidth - margin * 2, 9, true), {
      x: margin,
      y,
      size: 9,
      font: bold,
      color: rgb(0.059, 0.145, 0.251),
    });
  }

  // Page numbers
  const pages = pdf.getPages();
  pages.forEach((p, idx) => {
    p.drawText(`Page ${idx + 1} of ${pages.length}  •  NA Electronics Installment Management ERP`, {
      x: margin,
      y: 18,
      size: 7,
      font,
      color: rgb(0.45, 0.5, 0.58),
    });
  });

  return pdf.save();
}
