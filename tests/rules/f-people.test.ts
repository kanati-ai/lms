import { describe, expect, it } from "vitest";
import { readFile, readText } from "~/components/sheet-file";
import { isEmailAddress } from "~/config/email-address";
import { applyMapping, suggestMapping } from "~/config/import-fields";
import { firstNameOf } from "~/config/names";
import { checkValue, type FieldDef } from "~/config/profile-fields";
import { givenName } from "~/server/accounts.server";
import { normalEmail } from "~/server/person-index";

/** Area F, people, groups and enrolment: the rules that need no database (docs/testing/rules.json). */

describe("F1 one email address is one account, whatever its capitals or spaces", () => {
  it('F1 " Sam@Example.ORG " and "sam@example.org": the same address', () => {
    expect(normalEmail(" Sam@Example.ORG ")).toBe(normalEmail("sam@example.org"));
  });
  it("F1 an address with no @, with two, or with spaces inside: not an address", () => {
    expect(isEmailAddress("sam.example.org")).toBe(false);
    expect(isEmailAddress("sam@one@example.org")).toBe(false);
    expect(isEmailAddress("sam carter@example.org")).toBe(false);
  });
  it("F1 an address whose domain has no dot, or begins or ends with one: not an address", () => {
    expect(isEmailAddress("sam@example")).toBe(false);
    expect(isEmailAddress("sam@.example")).toBe(false);
    expect(isEmailAddress("sam@example.")).toBe(false);
  });
  it("F1 an address longer than can be delivered: not an address", () => {
    expect(isEmailAddress(`${"a".repeat(250)}@example.org`)).toBe(false);
  });
  it('F1 "sam@example.org": an address', () => {
    expect(isEmailAddress("sam@example.org")).toBe(true);
  });
});

describe("F2 a profile field's value is kept only when it fits the field's type and format", () => {
  const field = (o: Partial<FieldDef> = {}): FieldDef =>
    ({
      key: "f-0000f002",
      label: "Field",
      type: "text",
      help: "",
      options: [],
      format: "",
      purpose: "",
      required: false,
      unique: false,
      fill: "admin",
      personal: false,
      retired: false,
      ...o,
    }) as FieldDef;
  it("F2 letters in a number field: refused", () => {
    expect(checkValue(field({ type: "number" }), "twelve").ok).toBe(false);
  });
  it("F2 a date that is not a date: refused", () => {
    expect(checkValue(field({ type: "date" }), "31/02/2027").ok).toBe(false);
    expect(checkValue(field({ type: "date" }), "soon").ok).toBe(false);
  });
  it('F2 a format of two letters then six digits: "AB123456" is kept, "A1234567" is refused', () => {
    const f = field({ format: "AA999999" });
    expect(checkValue(f, "AB123456")).toEqual({ ok: true, value: "AB123456" });
    expect(checkValue(f, "A1234567").ok).toBe(false);
  });
  it("F2 text over 500 characters: refused", () => {
    expect(checkValue(field(), "x".repeat(501)).ok).toBe(false);
  });
  it("F2 a required field left empty: refused. An optional one left empty: kept as empty", () => {
    expect(checkValue(field({ required: true }), " ").ok).toBe(false);
    expect(checkValue(field(), "")).toEqual({ ok: true, value: null });
  });
  it("F2 a choice that is not on the field's list: refused", () => {
    expect(checkValue(field({ type: "choice", options: ["North", "South"] }), "East").ok).toBe(false);
  });
  it("F2 text of exactly 500 characters: kept", () => {
    expect(checkValue(field(), "x".repeat(500)).ok).toBe(true);
  });
});

describe("F3 an import's columns are matched to fields, and each row turned into values, as the mapping says", () => {
  it("F3 columns mapped to name and email: each row gives a name and an email, with spaces trimmed", () => {
    expect(applyMapping(["name", "email"], [[" Sam Carter ", " sam@example.org "]])).toEqual([
      { name: "Sam Carter", email: "sam@example.org" },
    ]);
  });
  it('F3 a column set to "Don\'t import": left out', () => {
    expect(applyMapping(["name", "", "email"], [["Sam", "ignore me", "sam@example.org"]])).toEqual([
      { name: "Sam", email: "sam@example.org" },
    ]);
  });
  it('F3 a heading of "E-mail address": suggested as the email field', () => {
    expect(suggestMapping("people", ["Name", "E-mail address"])).toEqual(["name", "email"]);
  });
  it("F3 two headings that could be the same field: only the first is given it", () => {
    expect(suggestMapping("people", ["Email", "E-mail address"])).toEqual(["email", ""]);
  });
});

describe("F4 a name given from outside is made fit for an account", () => {
  it("F4 a name holding control characters: they become spaces", () => {
    expect(givenName("Sam\u0000Carter\u0007")).toBe("Sam Carter");
  });
  it("F4 a name with runs of spaces: single spaces", () => {
    expect(givenName("Sam    Carter")).toBe("Sam Carter");
  });
  it("F4 a name of 200 characters: cut to 80", () => {
    expect(givenName("a".repeat(200))).toHaveLength(80);
  });
  it("F4 a name of nothing but spaces: empty", () => {
    expect(givenName("     ")).toBe("");
  });
});

describe("F18 Home greets a person by their first name, skipping a title in front of it", () => {
  it('F18 "Dr Helen Marsh": greeted as Helen', () => {
    expect(firstNameOf("Dr Helen Marsh")).toBe("Helen");
  });
  it('F18 "Helen Marsh": greeted as Helen', () => {
    expect(firstNameOf("Helen Marsh")).toBe("Helen");
  });
  it('F18 "Prof. Ann Lee": greeted as Ann', () => {
    expect(firstNameOf("Prof. Ann Lee")).toBe("Ann");
  });
  it('F18 a name that is only a title ("Dr"): greeted with no name rather than the title', () => {
    expect(firstNameOf("Dr")).toBe("");
  });
});

describe("F19 a CSV file or pasted rows are read as the headings and rows they hold, and no file can freeze the page", () => {
  const csv = (text: string) => readFile(new File([text], "people.csv"));
  it("F19 a CSV file: its headings and rows, with empty lines left out", async () => {
    expect(
      await csv("\uFEFFName,Email\r\nZoë Ó Sé,zoe@example.org\r\n\r\n,\r\nSam,sam@example.org\r\n"),
    ).toEqual({
      fileName: "people.csv",
      headings: ["Name", "Email"],
      rows: [
        ["Zoë Ó Sé", "zoe@example.org"],
        ["Sam", "sam@example.org"],
      ],
    });
  });
  it("F19 a cell in quotes holding a comma, a quote mark and a new line: kept as one cell", async () => {
    expect(await csv('Name,Note\n"Carter, Sam","said ""yes""\nthen left"\n')).toMatchObject({
      rows: [["Carter, Sam", 'said "yes"\nthen left']],
    });
  });
  it("F19 columns parted by semicolons: read as columns", async () => {
    expect(await csv("Name;Email\nSam;sam@example.org\n")).toMatchObject({
      headings: ["Name", "Email"],
      rows: [["Sam", "sam@example.org"]],
    });
  });
  it("F19 rows pasted from a spreadsheet, each with commas in a cell: the cells stay whole", async () => {
    const pasted =
      "Name\tDescription\nNorth\tLeeds, York, Hull\nSouth\tBath, Poole, Hove\nEast\tEly, Diss, Hythe\n";
    expect(await readText("pasted rows", pasted)).toMatchObject({
      headings: ["Name", "Description"],
      rows: [
        ["North", "Leeds, York, Hull"],
        ["South", "Bath, Poole, Hove"],
        ["East", "Ely, Diss, Hythe"],
      ],
    });
  });
  // The published weakness GHSA-2m3w-6mh6-8j3w: before Papa Parse 5.7.1 the time grew with the square of the file's
  // size, so this file took about half a minute and one at the 10 MB limit many minutes. Read properly it takes under
  // a second, so the limit leaves room for a slow computer.
  it("F19 a 4 MB file of one quoted column, made to be slow to read: answered within ten seconds", async () => {
    const text = '"ab"\n'.repeat(800_000);
    const began = performance.now();
    expect(await csv(text)).toMatch(/^The file has 799999 rows\./);
    expect(performance.now() - began).toBeLessThan(10_000);
  }, 120_000);
});
