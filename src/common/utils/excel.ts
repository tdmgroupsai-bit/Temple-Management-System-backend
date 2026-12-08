import { StreamableFile } from '@nestjs/common';
import ExcelJS from 'exceljs';

export interface SheetSpec {
  name: string;
  columns: { header: string; key: string; width?: number }[];
  rows: Record<string, unknown>[];
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Text typed by users (names, notes, messages) goes into cells. A value that starts with = + - @
 * would be run as a formula if the sheet is later saved as CSV and reopened, so such text gets a
 * leading apostrophe, which spreadsheets show as plain text. Other values pass through unchanged.
 */
// = + @ tab, carriage return, and (last, so it is not read as a range) the minus sign.
const FORMULA_START = new RegExp('^[=+@' + String.fromCharCode(9, 13, 45) + ']');

function safeCell(value: unknown): unknown {
  if (typeof value === 'string') return FORMULA_START.test(value) ? `'${value}` : value;
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value;
  return String(value);
}

/** Builds an .xlsx file (bold header row, frozen) and returns it as a download. */
export async function xlsxFile(filename: string, sheets: SheetSpec[]): Promise<StreamableFile> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Jain Temple Management Platform';
  for (const spec of sheets) {
    const sheet = workbook.addWorksheet(spec.name.slice(0, 31));
    sheet.columns = spec.columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width ?? Math.max(12, c.header.length + 2),
    }));
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    for (const row of spec.rows) {
      sheet.addRow(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, safeCell(value)])));
    }
  }
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return new StreamableFile(buffer, { type: XLSX_TYPE, disposition: `attachment; filename="${filename}"` });
}
