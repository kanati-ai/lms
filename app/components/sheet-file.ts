import { MAX_ROWS } from "~/config/import-fields";
import { parseCsv, readSpreadsheet } from "~/lib/outside/sheets";

/** Reads an Excel or CSV file, or pasted rows, in the browser into headings and rows. */

export type Sheet = { fileName: string; headings: string[]; rows: string[][] };

const cell = (v: unknown) =>
  v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);

function tidy(fileName: string, table: unknown[][]): Sheet | string {
  const rows = table.map((r) => r.map(cell)).filter((r) => r.some((c) => c.trim() !== ""));
  if (rows.length < 2) return "The file needs a row of column headings and at least one row below it.";
  const [headings = [], ...rest] = rows;
  if (rest.length > MAX_ROWS)
    return `The file has ${rest.length} rows. Import at most ${MAX_ROWS} at a time.`;
  return { fileName, headings: headings.map((h) => h.trim()), rows: rest };
}

export async function readFile(file: File): Promise<Sheet | string> {
  if (file.size > 10 * 1024 * 1024) return "The file is over 10 MB. Split it into smaller files.";
  if (/\.xlsx$/i.test(file.name)) {
    try {
      return tidy(file.name, await readSpreadsheet(file));
    } catch {
      return "That Excel file couldn't be read. Save it again as .xlsx or CSV and try again.";
    }
  }
  if (/\.(csv|txt|tsv)$/i.test(file.name)) return readText(file.name, await file.text());
  return "Choose an Excel (.xlsx) or CSV file.";
}

export async function readText(fileName: string, text: string): Promise<Sheet | string> {
  return tidy(fileName, await parseCsv(text.replace(/^﻿/, "")));
}
