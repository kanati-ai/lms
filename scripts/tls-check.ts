// Checks which TLS versions and methods live addresses really accept (docs/it/hosting-checks.md).
//
//   npm run tls:check -- lms.example.org [content.lms.example.org ...]
//
// Passes only when each accepts TLS 1.2 and 1.3 with strong methods and refuses TLS 1.0, TLS 1.1 and weak methods.
import { probeTls } from "../server/tls-probe.ts";

const hosts = process.argv.slice(2).filter((a) => !a.startsWith("-"));
if (hosts.length === 0) {
  console.error("Name the addresses to check, for example: npm run tls:check -- lms.example.org");
  process.exit(1);
}
let failures = 0;
for (const target of hosts) {
  const [host, port] = target
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .split(":");
  const r = await probeTls(host ?? "", Number(port ?? 443));
  console.log(`\n${target} (${new Date().toISOString()})`);
  for (const x of r.results)
    console.log(
      `  ${x.accepted ? "accepted" : "refused "}  ${x.test}${x.accepted ? `: ${x.version} ${x.cipher}` : ""}`,
    );
  for (const p of r.problems) console.log(`  FIX   ${p}`);
  if (r.problems.length === 0) console.log("  ok    Only TLS 1.2 and 1.3 with strong methods.");
  failures += r.problems.length;
}
process.exit(failures === 0 ? 0 : 1);
