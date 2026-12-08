/**
 * On Cloudflare the site's own built files (scripts, styles, pictures) are served by Cloudflare itself, before the
 * site's code runs, so they would go without the protections its pages carry (ASVS 14.4.4, 14.4.5). This plugin for
 * the Cloudflare build writes a `_headers` file beside them, which Cloudflare reads and applies to every one: the
 * same headers the site's pages carry (app/server/security.ts), so the two cannot drift apart. Cloudflare does not
 * serve the file itself. The Node.js server sets the same headers on its own (server/hardening.ts).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { securityHeaders } from "../app/server/security.ts";

/** The text of the `_headers` file: one rule for every file, then each type's character set. */
export function staticHeadersFile(): string {
  const all = Object.entries(securityHeaders({ production: true }))
    .map(([name, value]) => `  ${name}: ${value}`)
    .join("\n");
  // Text files name their character set (ASVS 14.4.1), which Cloudflare leaves out for these types.
  const typed = [
    ["/*.js", "text/javascript; charset=utf-8"],
    ["/*.css", "text/css; charset=utf-8"],
    ["/*.json", "application/json; charset=utf-8"],
    ["/*.svg", "image/svg+xml; charset=utf-8"],
  ]
    .map(([path, type]) => `${path}\n  Content-Type: ${type}`)
    .join("\n");
  return `/*\n${all}\n${typed}\n`;
}

export function kanatiStaticHeaders(): Plugin {
  let outDir = "";
  return {
    name: "kanati-static-headers",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    configResolved(config) {
      outDir = config.environments.client?.build.outDir ?? join(config.root, "build/client");
    },
    writeBundle() {
      writeFileSync(join(outDir, "_headers"), staticHeadersFile());
    },
  };
}
