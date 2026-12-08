/**
 * Where copies of people's names and email addresses are kept by other records, and which columns hold them
 * (ASVS 6.1.1, decision 0059). Text columns are stored encrypted whole; JSON columns piece by piece, keeping their
 * ids readable. Read by the hourly encryption of older rows (copies-store.server.ts) and the re-encryption when the
 * site's secret changes (reencrypt.server.ts); it imports nothing, so the command-line tools can use it.
 */
export type CopyPlace = {
  table: string;
  /** The columns that name one row. */
  keys: string[];
  /** Text columns, each stored encrypted. */
  text?: string[];
  /** JSON columns whose text is encrypted piece by piece, keeping their ids readable. */
  json?: string[];
};

/** Every place a copy is kept, with the columns that hold it. */
export const COPY_PLACES: readonly CopyPlace[] = [
  { table: "audit_events", keys: ["id"], text: ["target"], json: ["details"] },
  { table: "setting_changes", keys: ["id"], json: ["before", "after"] },
  { table: "email_sends", keys: ["id"], text: ["to_email", "subject", "body", "last_error"], json: ["data"] },
  { table: "help_requests", keys: ["id"], text: ["place_label"] },
  { table: "help_request_messages", keys: ["id"], text: ["body"] },
  // A learner's evidence (decision 0077): their note, the marker's comment and the names of their files.
  { table: "evidence_submissions", keys: ["id"], text: ["note", "comment"] },
  { table: "evidence_files", keys: ["id"], text: ["name"] },
  { table: "review_rounds", keys: ["id"], text: ["note"] },
  { table: "review_reviewers", keys: ["round_id", "user_id"], text: ["note"] },
  { table: "review_comments", keys: ["id"], text: ["text", "suggestion"] },
  { table: "review_attachments", keys: ["id"], text: ["name", "description"] },
  { table: "exam_result_changes", keys: ["id"], text: ["reason"] },
  { table: "exam_integrity_flags", keys: ["attempt_id"], text: ["note"], json: ["reasons"] },
  { table: "deletion_requests", keys: ["id"], text: ["note"] },
  { table: "person_notes", keys: ["id"], text: ["text"] },
  { table: "scorm_packages", keys: ["id"], json: ["checks_accepted"] },
  { table: "purchases", keys: ["id"], text: ["buyer_email"] },
  { table: "integration_people", keys: ["connection_id", "user_id"], text: ["external_ref"] },
  { table: "integration_idempotency", keys: ["connection_id", "key"], text: ["body"] },
  { table: "webhook_messages", keys: ["id"], text: ["body"] },
];

/** The hashes kept beside encrypted copies, to find them by: table, its keys, the column hashed, the hash, and how. */
export const COPY_HASHES: readonly {
  table: string;
  keys: string[];
  column: string;
  hash: string;
  kind: "email" | "ref";
}[] = [
  { table: "email_sends", keys: ["id"], column: "to_email", hash: "to_hash", kind: "email" },
  { table: "purchases", keys: ["id"], column: "buyer_email", hash: "buyer_hash", kind: "email" },
  {
    table: "integration_people",
    keys: ["connection_id", "user_id"],
    column: "external_ref",
    hash: "ref_hash",
    kind: "ref",
  },
];
