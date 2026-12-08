// The monthly check of the site's address records (docs/it/hosting-checks.md, Address records).
//
//   npm run dns:check -- --zone-file example.org.txt     every record, from the DNS provider's export
//   npm run dns:check -- lms.example.org content.example.org     named addresses only, looked up in public DNS
//
// Ends with a list of records to remove (exit code 1 when there are any) and of addresses to confirm are still the
// organisation's own.
import { readFileSync } from "node:fs";
import { checkRecords, type DnsRecord, parseZoneFile, recordsForNames } from "./dns-records.ts";

const args = process.argv.slice(2);
const zoneAt = args.indexOf("--zone-file");
let records: DnsRecord[];
if (zoneAt !== -1) {
  const file = args[zoneAt + 1];
  if (!file) throw new Error("Give the zone file after --zone-file.");
  records = parseZoneFile(readFileSync(file, "utf8"));
} else {
  const names = args.filter((a) => !a.startsWith("-"));
  if (names.length === 0) {
    console.error("Give --zone-file FILE, or the addresses to check.");
    process.exit(1);
  }
  records = await recordsForNames(names);
}
const report = await checkRecords(records);
console.log(`Address records checked ${new Date().toISOString()}: ${report.length}\n`);
for (const verdict of ["remove", "check", "ok"] as const) {
  const rows = report.filter((r) => r.verdict === verdict);
  if (rows.length === 0) continue;
  console.log({ remove: "REMOVE (points at nothing)", check: "CONFIRM (still yours?)", ok: "ok" }[verdict]);
  for (const r of rows)
    console.log(`  ${r.record.name} ${r.record.type} ${r.record.value}\n      ${r.reason}`);
  console.log("");
}
process.exit(report.some((r) => r.verdict === "remove") ? 1 : 0);
