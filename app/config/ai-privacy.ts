/**
 * What may arrive from a person's own AI (decision 0071, docs/claude-privacy.md): finished work only. Everything an
 * AI sends through the connection is checked here before anything is stored, and refused with a reason the AI can
 * act on when it looks like part of a conversation or carries personal details.
 *
 * The checks look for the marks a conversation or a personal detail leaves (turn-taking, "you said", an email
 * address, a phone number, a postcode), not for subjects: a course about phone safety, difficult conversations or
 * customer emails can still say "phone", "conversation" and "email". Speech in quotation marks is a scenario's
 * dialogue, not the AI talking to the person, so it is not read for conversation phrases.
 *
 * This file imports nothing, so the settings model, the server and the tests can all use it.
 */

export type ArrivalProblem = "conversation" | "personal" | "field";

export type ArrivalCheck =
  | { ok: true }
  | {
      ok: false;
      problem: ArrivalProblem;
      /** Where it was found, such as "page.blocks[2].text". */
      field: string;
      /** What was found, in a few words that repeat none of the content, such as "an email address". */
      what: string;
      /** The refusal as the AI reads it: what was found, where, and what to do instead. */
      reason: string;
    };

export type ArrivalRules = {
  /**
   * Fields whose job is to name someone on the site, such as the email address of a person to enrol or the support
   * phone number in the Help settings: personal details there are what was asked for. Conversation is still refused.
   */
  personalAllowed?: (key: string, path: string) => boolean;
  /** Fields holding drawing data (an icon's SVG shapes), whose long runs of numbers are coordinates. */
  drawing?: (key: string) => boolean;
};

/** Field names that would carry the conversation or its context rather than work. None of the tools has one. */
const FORBIDDEN_FIELD =
  /^(notes|context|transcript|conversation|chat|chat_?history|history|messages?|prompts?|reasoning|thinking|memory|instructions)$/i;

/** Fields that hold ids or colours: their runs of digits are not read as phone, card or postcode numbers. */
const ID_LIKE = (key: string) => /^(id|ids|[a-z]+Id|from|to)$/.test(key);

// ---- Conversation ----

const ROLE = "(user|human|assistant|ai|claude|chatgpt|gpt|system|model|bot|me|you)";
/** A line that starts with a speaker's label, as a chat transcript does: "User:", "**Assistant:**", "> Human:". */
const TURN = new RegExp(`^[\\s>*_#\\[(-]*${ROLE}[\\s*_\\])]*:`, "gim");
/** Two turns run together on one line: "User: ... Assistant: ...". */
const INLINE_TURNS = /\b(user|human|me)\s*:\s*\S[\s\S]{0,2000}?\b(assistant|ai|claude|chatgpt|bot)\s*:\s*\S/i;

/** Phrases an AI uses to the person it is talking with, or about them. */
const CHAT_PHRASES: { pattern: RegExp; what: string }[] = [
  { pattern: /\byou said\b/i, what: '"you said"' },
  { pattern: /\byou told me\b/i, what: '"you told me"' },
  { pattern: /\bas you (asked|requested|wanted|suggested)\b/i, what: '"as you asked"' },
  { pattern: /\byou asked (me|for (this|these|it|that|a|an|the))\b/i, what: '"you asked me"' },
  { pattern: /\byou mentioned (that|earlier|before|to me|above)\b/i, what: '"you mentioned"' },
  { pattern: /\b(as|what) we discussed\b/i, what: '"as we discussed"' },
  { pattern: /\bwe discussed (earlier|above|before)\b/i, what: '"we discussed earlier"' },
  { pattern: /\bin our (chat|conversation|discussion)\b/i, what: '"in our conversation"' },
  {
    pattern: /\b(earlier|above|before|previously) in (this|our) (chat|conversation|thread)\b/i,
    what: '"earlier in this chat"',
  },
  {
    pattern: /\b(your|my) (last|previous|earlier) (message|reply|response|prompt)\b/i,
    what: "a previous message",
  },
  { pattern: /\bper your request\b/i, what: '"per your request"' },
  {
    pattern: /\bthe user (said|told|asked|mentioned|wants|wanted|shared|explained|is called)\b/i,
    what: '"the user said"',
  },
  {
    pattern: /\b(would you like me to|let me know if you('d| would) like)\b/i,
    what: "a question to the person",
  },
  { pattern: /\bi hope this helps\b/i, what: '"I hope this helps"' },
  { pattern: /\bas an ai( language)?( model)?\b/i, what: '"as an AI"' },
  { pattern: /\bhere('s| is) (the|a|your) (transcript|conversation|chat)\b/i, what: "a transcript" },
];

/** Speech in quotation marks (a scenario's dialogue): removed before the phrases are looked for. */
const QUOTED = /"[^"\n]{0,600}"|“[^”\n]{0,600}”|„[^“”\n]{0,600}[“”]|«[^»\n]{0,600}»/g;

function conversationIn(text: string): string | null {
  const turns = [...text.matchAll(TURN)].map((m) => (m[1] ?? "").toLowerCase());
  if (turns.length >= 2 && new Set(turns).size >= 2) return "turns between speakers, as in a chat";
  if (INLINE_TURNS.test(text)) return "turns between speakers, as in a chat";
  const unquoted = text.replace(QUOTED, " ");
  for (const { pattern, what } of CHAT_PHRASES) if (pattern.test(unquoted)) return what;
  return null;
}

// ---- Personal details ----

const EMAIL = /[A-Za-z0-9._%+'-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;
/** Addresses kept for examples (RFC 2606 and 6761): a course may show one. */
const EXAMPLE_DOMAIN = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/i;
/** A run that may be a phone number: it starts with + or 0 and has digits, spaces, dots, dashes and brackets. */
const PHONE_RUN = /(?:\+|\b0)[\d ().-]{7,24}\d/g;
/** The North American form, 555-123-4567 or (555) 123 4567. */
const PHONE_NANP = /(?:\(\d{3}\)|\b\d{3})[ .-]\d{3}[ .-]\d{4}\b/;
/** A UK postcode, written in capitals as on an envelope. */
const POSTCODE = /\b(GIR ?0AA|[A-PR-UWYZ][A-HK-Y]?\d[A-Z\d]? ?\d[ABD-HJLNP-UW-Z]{2})\b/;
/** An Irish Eircode. */
const EIRCODE = /\b[AC-FHKNPRTV-Y]\d{2} ?[AC-FHKNPRTV-Y]\d[AC-FHKNPRTV-Y\d]{2}\b/;
/** A UK National Insurance number. */
const NATIONAL_INSURANCE =
  /\b(?!BG|GB|NK|KN|TN|NT|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/;
/** A date of birth given as one: "Date of birth: 3/4/1980", "DOB - 1980". */
const BIRTH_DATE = /\b(date of birth|d\.o\.b\.?|dob)\s*[:\-–]\s*\d/i;
/** A payment card's number: 13 to 19 digits, in groups or not. */
const CARD_RUN = /\b(?:\d[ -]?){12,18}\d\b/g;

const digits = (s: string) => s.replace(/\D/g, "");

function looksLikePhone(run: string): boolean {
  const d = digits(run);
  if (run.startsWith("+")) return d.length >= 9 && d.length <= 15;
  if (d.startsWith("00")) return d.length >= 11 && d.length <= 17;
  // A national number written from its leading 0: ten or eleven digits.
  return d.length === 10 || d.length === 11;
}

function luhn(number: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = number.length - 1; i >= 0; i--) {
    let n = Number(number[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

function personalIn(text: string, drawing: boolean): string | null {
  for (const m of text.matchAll(EMAIL)) if (!EXAMPLE_DOMAIN.test(m[1] ?? "")) return "an email address";
  if (BIRTH_DATE.test(text)) return "a date of birth";
  if (drawing) return null;
  for (const m of text.matchAll(PHONE_RUN)) if (looksLikePhone(m[0])) return "a phone number";
  if (PHONE_NANP.test(text)) return "a phone number";
  if (NATIONAL_INSURANCE.test(text)) return "a National Insurance number";
  for (const m of text.matchAll(CARD_RUN)) {
    const d = digits(m[0]);
    if (d.length >= 13 && d.length <= 19 && !/^(\d)\1+$/.test(d) && luhn(d)) return "a payment card number";
  }
  if (POSTCODE.test(text) || EIRCODE.test(text)) return "a postcode";
  return null;
}

// ---- Walking what arrived ----

type Found = { key: string; path: string; text: string };

const MAX_DEPTH = 12;
const MAX_STRINGS = 20_000;

function* strings(
  value: unknown,
  path: string,
  key: string,
  depth: number,
): Generator<Found | { badKey: string; path: string }> {
  if (depth > MAX_DEPTH) return;
  if (typeof value === "string") {
    yield { key, path, text: value };
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) yield* strings(value[i], `${path}[${i}]`, key, depth + 1);
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const at = path ? `${path}.${k}` : k;
      if (FORBIDDEN_FIELD.test(k)) {
        yield { badKey: k, path: at };
        continue;
      }
      yield* strings(v, at, k, depth + 1);
    }
  }
}

const CONVERSATION_FIX =
  "Send only the finished work: never the conversation with the person, a summary of it, their messages or your reasoning. If it is speech in a scenario, put it in quotation marks.";
const PERSONAL_FIX =
  "Personal details never go to the site: take them out and send the work alone. Where an example is needed, use a made-up one such as name@example.com; real contact details are for the person to add themselves.";

/**
 * Checks everything an AI sent with one tool call. The first problem found is returned, with where it was and what
 * to do; nothing in the reason repeats what was sent.
 */
export function checkArrival(input: unknown, rules: ArrivalRules = {}): ArrivalCheck {
  let seen = 0;
  for (const found of strings(input, "", "", 0)) {
    if ("badKey" in found)
      return {
        ok: false,
        problem: "field",
        field: found.path,
        what: `a field called "${found.badKey}"`,
        reason: `Nothing was stored. There is no field for "${found.badKey}" (at ${found.path}): the site takes only the work itself, in the fields the tool describes. ${CONVERSATION_FIX}`,
      };
    if (++seen > MAX_STRINGS) break;
    const said = conversationIn(found.text);
    if (said)
      return {
        ok: false,
        problem: "conversation",
        field: found.path || "the text",
        what: said,
        reason: `Nothing was stored. ${found.path || "The text"} looks like part of a conversation (${said}). ${CONVERSATION_FIX}`,
      };
    if (rules.personalAllowed?.(found.key, found.path)) continue;
    const personal = personalIn(found.text, ID_LIKE(found.key) || (rules.drawing?.(found.key) ?? false));
    if (personal)
      return {
        ok: false,
        problem: "personal",
        field: found.path || "the text",
        what: personal,
        reason: `Nothing was stored. ${found.path || "The text"} carries ${personal}. ${PERSONAL_FIX}`,
      };
  }
  return { ok: true };
}

/** The size of what arrived, in bytes as sent: what the log and the person's record keep instead of the content. */
export function arrivalBytes(input: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(input) ?? "").length;
  } catch {
    return 0;
  }
}

/** The longest a note from an AI may be: a few sentences on what the person should check, nothing more. */
export const AI_NOTE_LIMIT = 500;
