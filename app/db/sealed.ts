import { customType } from "drizzle-orm/pg-core";

/**
 * Columns whose values are personal results, or a person's name kept with a record, and are stored encrypted (ASVS 6.1.1, decision 0059). A value written
 * to one is handed to the database layer as a `Seal`, which encrypts it before the query is sent
 * (app/server/db.ts); a value read back has already been opened there. No value of these columns is ever sent to
 * the database in the clear, and SQL cannot compare, sum or sort them: that is done in the server.
 */
export class Seal {
  constructor(
    readonly value: unknown,
    /** True for a JSON column, where the encrypted text is stored as a JSON string. */
    readonly json: boolean,
    /**
     * True for a JSON record whose shape stays readable (`sealedLeaves`): each piece of text in it is encrypted on
     * its own, except the ids and kinds the site looks records up by (`keptClear`).
     */
    readonly leaves = false,
  ) {}
}

/**
 * The parts of a record kept with its text encrypted (`sealedLeaves`) that stay as written: ids, lists of ids, and
 * the short codes saying what kind of thing a record is. Nothing a person typed or is called is under these names.
 */
export const keptClear = (key: string): boolean =>
  /^(id|ids|ref|refs)$|[a-z](Id|Ids|Ref)$|^(action|kind|kinds|status|state|request|type|key|keys|field|doc|role|roles|version|at|scope|via|outcome|method|mode)$/.test(
    key,
  );

/**
 * A record of what happened (an audit log entry's details, an email's details, a change's before and after) whose
 * text may name people: each piece of text in it is stored encrypted, its shape and its ids stay readable, so the
 * site can still find records by the ids in them (ASVS 6.1.1, decision 0059).
 */
export const sealedLeaves = <T>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => "jsonb",
    toDriver: (value) => new Seal(value, true, true) as unknown as string,
    fromDriver: (value) => value as unknown as T,
  })(name);

/** Text about a person kept with a record: the name printed on a certificate. */
export const sealedText = customType<{ data: string; driverData: string }>({
  dataType: () => "text",
  toDriver: (value) => new Seal(value, false) as unknown as string,
  fromDriver: (value) => String(value),
});

/** A number: a score or a percentage. Stored as text. */
export const sealedReal = customType<{ data: number; driverData: string }>({
  dataType: () => "text",
  toDriver: (value) => new Seal(value, false) as unknown as string,
  // Rows stored before encryption hold the number as text.
  fromDriver: (value) => (typeof value === "string" ? Number(value) : (value as unknown as number)),
});

/** A yes or no: passed, or correct. Stored as text. */
export const sealedBoolean = customType<{ data: boolean; driverData: string }>({
  dataType: () => "text",
  toDriver: (value) => new Seal(value, false) as unknown as string,
  fromDriver: (value) => (typeof value === "string" ? value === "true" : (value as unknown as boolean)),
});

/** Answers, marks or data a course saved. Stored as JSON holding the encrypted text. */
export const sealedJson = <T>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => "jsonb",
    toDriver: (value) => new Seal(value, true) as unknown as string,
    fromDriver: (value) => value as unknown as T,
  })(name);
