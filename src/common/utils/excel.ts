import { StreamableFile } from '@nestjs/common';
import ExcelJS from 'exceljs';

export interface SheetSpec {
  name: string;
  columns: { header: string; key: string; width?: number }[];
  rows: Record<string, unknown>[];
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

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
    for (const row of spec.rows) sheet.addRow(row);
  }
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return new StreamableFile(buffer, { type: XLSX_TYPE, disposition: `attachment; filename="${filename}"` });
}
