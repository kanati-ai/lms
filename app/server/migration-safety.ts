/**
 * Whether a database change only adds (decision 37): new tables, columns, indexes and the like. Going back to the
 * previous version of the site after an update keeps the database as the update left it, which is safe only when
 * every change in between only added things. A change that removes or reshapes must say so with a line
 * `-- not additive: <reason>`, and then going back past that release is refused.
 */

/** Statements that remove or reshape what is already there. */
const TAKES_AWAY = [
  /\bdrop\s+(table|column|schema|type|view|function|index|constraint|sequence)\b/i,
  /\brename\s+(column|to|constraint)\b/i,
  /\balter\s+column\s+\S+\s+(set\s+data\s+type|type)\b/i,
  /\balter\s+column\s+\S+\s+set\s+not\s+null\b/i,
  /\btruncate\b/i,
  /\bdelete\s+from\b/i,
];

export const NOT_ADDITIVE_MARK = /^--\s*not additive:\s*\S+/im;

/** What a change does that isn't just adding, ignoring comments; empty when it only adds. */
export function takesAway(sql: string): string[] {
  const code = sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
  return TAKES_AWAY.flatMap((re) => {
    const m = re.exec(code);
    return m ? [m[0].replace(/\s+/g, " ").toLowerCase()] : [];
  });
}

/**
 * True when a change only adds, or false when it takes away (whether or not it says so) or says it is not
 * additive: a change can add only columns and still make the data unreadable to an earlier version (decision 0059).
 */
export const isAdditive = (sql: string) => takesAway(sql).length === 0 && !NOT_ADDITIVE_MARK.test(sql);
