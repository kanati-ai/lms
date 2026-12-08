import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { type Hint, hintFileSchema } from "../../app/config/hints.ts";

/**
 * Reading the help hint registry (docs/features/context-help.md, decision 49): one YAML file per area in docs/hints/.
 * The site's build reads it through scripts/hints-plugin.ts and `npm run docs:check` through
 * scripts/docs/hints-check.ts. It imports nothing of the product's beyond the format, so both can use it.
 */

export const HINTS_DIR = "docs/hints";

export type HintProblem = { where: string; message: string };
/** A hint, with the registry file it is in. */
export type FiledHint = Hint & { file: string };

/** Every hint in the registry, each checked against the format; problems name the file and the field. */
export function loadHints(root: string): { hints: FiledHint[]; problems: HintProblem[] } {
  const dir = join(root, HINTS_DIR);
  const hints: FiledHint[] = [];
  const problems: HintProblem[] = [];
  if (!existsSync(dir)) return { hints, problems };
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith(".yaml")) continue;
    const file = `${HINTS_DIR}/${name}`;
    let raw: unknown;
    try {
      raw = parse(readFileSync(join(root, file), "utf8"));
    } catch (e) {
      problems.push({ where: file, message: `Not readable as YAML: ${(e as Error).message.split("\n")[0]}` });
      continue;
    }
    const got = hintFileSchema.safeParse(raw);
    if (!got.success) {
      for (const i of got.error.issues) {
        const at = i.path.map(String);
        // Name the hint by its id when the problem is inside one.
        const index = at[0] === "hints" ? Number(at[1]) : Number.NaN;
        const id = Number.isNaN(index) ? null : (raw as { hints?: { id?: unknown }[] })?.hints?.[index]?.id;
        problems.push({
          where: typeof id === "string" ? `${file} (${id})` : file,
          message: `${at.join(".") || "file"}: ${i.message}`,
        });
      }
      continue;
    }
    for (const h of got.data.hints) {
      if (hints.some((x) => x.id === h.id))
        problems.push({ where: `${file} (${h.id})`, message: `Another hint has the id ${h.id}.` });
      hints.push({ ...h, integrations: got.data.integrations, file });
    }
  }
  return { hints, problems };
}
