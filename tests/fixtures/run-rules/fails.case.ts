import { expect, it } from "vitest";

// A run that fails still lists what it skipped.
it("fails on purpose", () => expect(1 + 1).toBe(3));
