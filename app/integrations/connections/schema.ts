import { index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "../../db/auth-schema";
import { enrolments } from "../../db/schema";
import { sealedText } from "../../db/sealed";

/**
 * The tables of inbound connections (decision 43): other systems that enrol people through the site's API. They
 * belong to this integration alone and are made by its own database change; nothing outside
 * app/integrations/connections/ writes to them.
 */

/** A connection another system uses, with its key kept only as a hash. */
export const integrationConnections = pgTable("integration_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** The key's visible start, such as "klc_3f9a12bc", for recognising it; unique, and how a key is looked up. */
  keyPrefix: text("key_prefix").notNull().unique(),
  /** SHA-256 of the whole key, in hex. The key itself is shown once and never stored. */
  keyHash: text("key_hash").notNull(),
  /** What it may do: "enrol" and "results.read" (CONNECTION_PERMISSIONS in model.ts). */
  permissions: text("permissions").array().notNull(),
  /** The courses it may enrol people on; null for every published course. */
  courseIds: uuid("course_ids").array(),
  /** When the key stops working; null for never. */
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** When the current key was made (at creation, and again when it is replaced). */
  keyMadeAt: timestamp("key_made_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedBy: text("revoked_by"),
});

/** The other system's own reference for a person (a customer or licence number), one per person per connection. */
export const integrationPeople = pgTable(
  "integration_people",
  {
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => integrationConnections.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The other system's own reference for the person, stored encrypted: it may be their email address. */
    externalRef: sealedText("external_ref").notNull(),
    /** A keyed hash of the reference, to find the person by it (decision 0059). */
    refHash: text("ref_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.connectionId, t.userId] }),
    uniqueIndex("integration_people_ref").on(t.connectionId, t.refHash),
  ],
);

/** The enrolments a connection made or was told about, so it can read back only its own. */
export const integrationEnrolments = pgTable(
  "integration_enrolments",
  {
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => integrationConnections.id, { onDelete: "cascade" }),
    enrolmentId: uuid("enrolment_id")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.connectionId, t.enrolmentId] })],
);

/**
 * Requests made with an Idempotency-Key, and the answer given, kept for 24 hours so a repeat gets the same answer
 * and changes nothing.
 */
export const integrationIdempotency = pgTable(
  "integration_idempotency",
  {
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => integrationConnections.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    /** SHA-256 of the method, address and body, so the same key with a different request is refused. */
    requestHash: text("request_hash").notNull(),
    /** Null while the first request is still being dealt with. */
    status: integer("status"),
    /** The answer given, stored encrypted: it holds the person's name and email address (decision 0059). */
    body: sealedText("body"),
    location: text("location"),
    /** The person the answer names, so deleting them deletes it (it holds their name and email address). */
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.connectionId, t.key] }),
    index("integration_idempotency_created").on(t.createdAt),
  ],
);

/** Each call made with a connection's key, for the administrator's log of recent calls; kept 90 days. */
export const integrationCalls = pgTable(
  "integration_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => integrationConnections.id, { onDelete: "cascade" }),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    method: text("method").notNull(),
    /** The address without its query, such as /api/v1/enrolments. */
    path: text("path").notNull(),
    status: integer("status").notNull(),
    /** What happened, in a few words, without anything the request carried. */
    outcome: text("outcome").notNull(),
  },
  (t) => [index("integration_calls_connection").on(t.connectionId, t.at)],
);
