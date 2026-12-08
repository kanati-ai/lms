import { describe, expect, it } from "vitest";

// One test that runs and five that do not, each skipped a different way.
it("runs", () => expect(true).toBe(true));

it.skip("is skipped by name", () => expect(true).toBe(false));

describe.skip("a skipped group", () => {
  it("first inside", () => expect(true).toBe(false));
  it("second inside", () => expect(true).toBe(false));
});

it.todo("is still to do");

it("is skipped with a reason", (ctx) => ctx.skip("no browser on this machine"));
