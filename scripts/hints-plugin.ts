/**
 * Builds the help hint registry (docs/hints, decision 49) into the site. The registry is YAML, which the site never
 * reads while it runs (decision 48): this plugin for the build reads it, checks it against the format and makes it
 * two generated modules of plain data, for the Node.js build and the Cloudflare build alike:
 *
 *  - "virtual:kanati-hints": the core product's hints, for every screen;
 *  - "virtual:kanati-hints/integrations": the Integrations package's hints, imported only by the package's own pages
 *    (app/integrations/hints.ts), so nothing of them is in the core screens.
 *
 * A faulty registry file stops the build, naming the file and the field.
 */
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";
import { HINTS_DIR, loadHints } from "./docs/hints.ts";

export const HINTS_MODULE = "virtual:kanati-hints";
export const PACKAGE_HINTS_MODULE = "virtual:kanati-hints/integrations";

/** The generated module for one side: the hints as plain data, without the registry file each came from. */
export function hintsModule(root: string, integrations: boolean): string {
  const { hints, problems } = loadHints(root);
  if (problems.length)
    throw new Error(
      `The help hints cannot be built in. ${problems.map((p) => `${p.where}: ${p.message}`).join(" ")}`,
    );
  const list = hints.filter((h) => h.integrations === integrations).map(({ file: _file, ...h }) => h);
  return `export const hints = ${JSON.stringify(list)};\n`;
}

export function kanatiHints(): Plugin {
  let root = process.cwd();
  const virtual = (id: string) => `\0${id}`;
  return {
    name: "kanati-hints",
    enforce: "pre",
    config(config) {
      root = resolve(config.root ?? process.cwd());
    },
    resolveId(source) {
      return source === HINTS_MODULE || source === PACKAGE_HINTS_MODULE ? virtual(source) : null;
    },
    load(id) {
      if (id !== virtual(HINTS_MODULE) && id !== virtual(PACKAGE_HINTS_MODULE)) return null;
      const dir = join(root, HINTS_DIR);
      if (existsSync(dir))
        for (const name of readdirSync(dir)) if (name.endsWith(".yaml")) this.addWatchFile(join(dir, name));
      try {
        return hintsModule(root, id === virtual(PACKAGE_HINTS_MODULE));
      } catch (error) {
        this.error((error as Error).message);
      }
    },
  };
}
