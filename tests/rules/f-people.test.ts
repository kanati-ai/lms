import { describe, expect, it } from "vitest";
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
