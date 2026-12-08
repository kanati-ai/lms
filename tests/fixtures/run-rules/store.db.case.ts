import { describe, expect, it } from "vitest";

// Written as every database test file is: it reads the setting and skips itself when there is none
// It connects to nothing; it only checks what it was given.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("needs the database", () => {
  it("is given a database's address, never the word none", () => {
    expect(url).toMatch(/^postgres:\/\//);
  });
});
