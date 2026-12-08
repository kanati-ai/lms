// Reads and answers Review notes left on a test site (decision 65, docs/features/review-notes.md).
// Usage, with DATABASE_URL set to the test site's database (from .env.local, say):
//   node --env-file-if-exists=.env.local node_modules/tsx/dist/cli.mjs scripts/review-notes.ts list [open|done|all]
//   ... scripts/review-notes.ts reply <number> "<text>"         replies; the note stays open
//   ... scripts/review-notes.ts reply <number> "<text>" --done  replies and marks it done
//   ... scripts/review-notes.ts done <number>                   marks it done
// The database's address is never printed.
import pg from "pg";
import {
  deskNotes,
  formatNotes,
  markDone,
  REPLY_LIMIT,
  replyToNote,
} from "../app/server/review-notes/answers.ts";

const USAGE = `Usage: scripts/review-notes.ts list [open|done|all]
       scripts/review-notes.ts reply <number> "<text>" [--done]
       scripts/review-notes.ts done <number>`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [command, ...rest] = process.argv.slice(2);
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) fail("DATABASE_URL is not set: point it at the test site's database.");
if (!command || !["list", "reply", "done"].includes(command)) fail(USAGE);

const number = (value: string | undefined) => {
  const n = Number(value);
  if (!value || !Number.isSafeInteger(n) || n < 1) fail(`Give the note's number.\n${USAGE}`);
  return n;
};

const client = new pg.Client({ connectionString: url });
try {
  await client.connect();
} catch {
  // The error can carry the address; only say what happened.
  fail("Could not connect to the database. Check DATABASE_URL.");
}
try {
  if (command === "list") {
    const which = (rest[0] ?? "open") as "open" | "done" | "all";
    if (!["open", "done", "all"].includes(which)) fail(USAGE);
    const notes = await deskNotes(client, which);
    console.log(
      `${notes.length} ${which === "all" ? "" : `${which} `}note${notes.length === 1 ? "" : "s"}\n`,
    );
    console.log(formatNotes(notes));
  } else if (command === "reply") {
    const id = number(rest[0]);
    const text = rest.filter((a, i) => i > 0 && a !== "--done").join(" ");
    if (!text.trim()) fail(`Give the reply's words.\n${USAGE}`);
    if (text.trim().length > REPLY_LIMIT) fail(`A reply is at most ${REPLY_LIMIT} characters.`);
    const done = rest.includes("--done");
    if (!(await replyToNote(client, id, text, { done }))) fail(`There is no note #${id}.`);
    console.log(`Replied to note #${id}${done ? " and marked it done" : ""}.`);
  } else {
    const id = number(rest[0]);
    if (!(await markDone(client, id))) fail(`There is no note #${id}.`);
    console.log(`Note #${id} is done.`);
  }
} finally {
  await client.end();
}
