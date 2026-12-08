import { resolve } from "node:path";
import { vi } from "vitest";

/**
 * The proof that a Unit Test checks its rule (docs/testing/rules.json): with BREAK set to one of a rule's
 * "decidedIn" places ("app/config/x.ts:name"), that export is swapped, for this run only, for one that fails
 * loudly, so every test of the rule should go red. Nothing in the product is changed. Used by
 * `tests/rules/support/break.config.ts` only.
 */
const target = process.env.BREAK;
if (target) {
  const at = target.lastIndexOf(":");
  const file = resolve(process.cwd(), target.slice(0, at));
  const name = target.slice(at + 1);
  vi.doMock(file, async (original) => {
    const real = (await original()) as Record<string, unknown>;
    const broken =
      typeof real[name] === "function"
        ? () => {
            throw new Error(`Broken on purpose: ${target}`);
          }
        : undefined;
    return { ...real, [name]: broken };
  });
}
