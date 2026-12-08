/**
 * Spreadsheets read and made in the browser, the one place the site imports papaparse, read-excel-file and
 * write-excel-file (docs/security/components.md, "Outside libraries wrapped"; decision 0004). Each is loaded only
 * when a page needs it, and only these three things are exposed.
 */

/** The rows of the first sheet of an Excel (.xlsx) file. */
export async function readSpreadsheet(file: File): Promise<unknown[][]> {
  const { readSheet } = await import("read-excel-file/browser");
  return (await readSheet(file)) as unknown[][];
}

/** The rows of a CSV file's text, empty lines left out. */
export async function parseCsv(text: string): Promise<string[][]> {
  const Papa = (await import("papaparse")).default;
  return Papa.parse<string[]>(text, { skipEmptyLines: "greedy" }).data;
}

/** Makes an Excel (.xlsx) file from rows of cells, or from named sheets of rows, and saves it in the browser. */
export async function saveSpreadsheet(data: unknown, fileName: string): Promise<void> {
  const writeXlsxFile = (await import("write-excel-file/browser")).default;
  await writeXlsxFile(data as never).toFile(fileName);
}
