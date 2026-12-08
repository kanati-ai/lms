import { boolean, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
// A relative path, so the database tool that writes the changes can read this file too.
import { user } from "../../db/auth-schema";

/**
 * Single sign-on's own tables (decision 44), made by its own database change and never touched by the core. The
 * connections themselves are settings in the configuration model; these hold what the site finds out about them.
 * Each is the same for every kind of connection, so SAML connections use them too when they are built.
 */

/**
 * Each email domain of a connection and its proof: the random value the domain's DNS record must hold, and when it
 * was last found. A domain moved to another connection is proved again, with that connection's own value.
 */
export const ssoDomains = pgTable(
  "sso_domains",
  {
    connectionId: uuid("connection_id").notNull(),
    domain: text("domain").notNull(),
    token: text("token").notNull(),
    provedAt: timestamp("proved_at", { withTimezone: true }),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    /** found, missing, wrong (a record with another value) or unreachable: what the last check found. */
    lastResult: text("last_result"),
    /** Checks in a row, a day apart, that found a proved domain's record gone. */
    missed: integer("missed").notNull().default(0),
    /** Set when a proved domain's record went and the connection was switched off; cleared when it is proved again. */
    lostAt: timestamp("lost_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.connectionId, t.domain] })],
);

/** How each connection is doing: its last test, and whether the login service is refusing the site's details. */
export const ssoConnectionState = pgTable("sso_connection_state", {
  connectionId: uuid("connection_id").primaryKey(),
  lastTestAt: timestamp("last_test_at", { withTimezone: true }),
  lastTestOk: boolean("last_test_ok"),
  /** What the last test found, in plain words. */
  lastTestWords: text("last_test_words"),
  /** Since when sign-ins have failed because the login service refused the site's details; cleared by a success. */
  refusedSince: timestamp("refused_since", { withTimezone: true }),
  lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Who has signed in through each connection: for its card, the person's data download and deletion. */
export const ssoPeople = pgTable(
  "sso_people",
  {
    connectionId: uuid("connection_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    firstAt: timestamp("first_at", { withTimezone: true }).notNull().defaultNow(),
    lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
    signIns: integer("sign_ins").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.connectionId, t.userId] })],
);
