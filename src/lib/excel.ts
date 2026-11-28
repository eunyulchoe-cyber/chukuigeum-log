import * as XLSX from "xlsx";
import { APP_NAME, copyForType } from "./copy";
import type { EventRecord, GuestRecord } from "./types";
import { formatDateTime, formatWon } from "./format";
import { deliverFile, safeFileName } from "./files";

export function buildWorkbook(event: EventRecord, guests: GuestRecord[]): XLSX.WorkBook {
  const c = copyForType(event.type);
  const rows: (string | number)[][] = [
    [APP_NAME],
    ["행사", event.name],
    ["종류", event.type],
    ["날짜", event.date],
    [],
    ["이름", "관계", c.excelAmountHeader, "메모", "접수 시각", c.videoShort],
  ];
  for (const g of guests) {
    rows.push([
      g.name,
      g.relation || "",
      g.amount,
      g.memo || "",
      formatDateTime(g.createdAt),
      g.hasVideo ? "있음" : "없음",
    ]);
  }
  const total = guests.reduce((s, g) => s + g.amount, 0);
  rows.push([]);
  rows.push(["총건수", guests.length]);
  rows.push(["총합계", total, formatWon(total)]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 10 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, c.excelSheet);
  return wb;
}

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Saves (browser) or shares (Android app) the workbook. Resolves true when it was handed over. */
export async function downloadWorkbook(event: EventRecord, guests: GuestRecord[]): Promise<boolean> {
  const wb = buildWorkbook(event, guests);
  const c = copyForType(event.type);
  const fileName = `${safeFileName(event.name)}_${APP_NAME}_${c.excelFileSuffix}.xlsx`;
  const base64 = XLSX.write(wb, { type: "base64", bookType: "xlsx" }) as string;
  return deliverFile({ fileName, mime: XLSX_MIME, base64, title: fileName });
}
