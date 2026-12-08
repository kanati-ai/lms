/**
 * Dates must be written the same way on the server and in the browser, or the browser throws the server's page
 * away and draws it again (a "hydration" mismatch), which is slow and loses a click made in the meantime.
 * Different date libraries disagree on one word: the short form of September is "Sept" in some (Node, Chromium)
 * and "Sep" in others (Safari, other Node versions). This makes every one of them write "Sep", once, for the whole
 * site: it is imported by app/root.tsx, which both the server and the browser load first.
 */
const sept = /\bSept\b/g;
const done = Symbol.for("kanati.same-dates");
const g = globalThis as unknown as Record<symbol, boolean>;

if (!g[done]) {
  g[done] = true;
  for (const name of ["toLocaleDateString", "toLocaleString"] as const) {
    const original = Date.prototype[name];
    Date.prototype[name] = function (this: Date, ...args: Parameters<typeof original>) {
      return original.apply(this, args).replace(sept, "Sep");
    };
  }
  const format = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format")?.get;
  if (format)
    Object.defineProperty(Intl.DateTimeFormat.prototype, "format", {
      configurable: true,
      get(this: Intl.DateTimeFormat) {
        const bound = format.call(this) as (date?: Date | number) => string;
        return (date?: Date | number) => bound(date).replace(sept, "Sep");
      },
    });
  const toParts = Intl.DateTimeFormat.prototype.formatToParts;
  Intl.DateTimeFormat.prototype.formatToParts = function (this: Intl.DateTimeFormat, date?: Date | number) {
    return toParts
      .call(this, date)
      .map((p) => (p.type === "month" ? { ...p, value: p.value.replace(sept, "Sep") } : p));
  };
}

export {};
