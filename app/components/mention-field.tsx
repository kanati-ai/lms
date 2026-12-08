import { useId, useRef, useState } from "react";

/**
 * A comment box where typing @ lists the people who can be mentioned (docs/features/admin-completion.md,
 * section 8). Choosing one inserts "@Their Name" and adds a hidden "mention" field with their id, so the
 * server knows who to tell. Works with the keyboard: arrows to move, Enter or Tab to choose, Escape to close.
 */
export type Mentionable = { id: string; name: string; about: string };

export function MentionField({
  people,
  multiline,
  id,
  name,
  label,
  className,
  placeholder,
  rows = 3,
  required = true,
}: {
  people: Mentionable[];
  multiline?: boolean;
  id: string;
  name: string;
  label: string;
  className: string;
  placeholder?: string;
  rows?: number;
  /** Whether words must be written: a review comment can be a label or a suggested wording alone. */
  required?: boolean;
}) {
  const listId = useId();
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const [query, setQuery] = useState<{ start: number; text: string } | null>(null);
  const [active, setActive] = useState(0);
  const [chosen, setChosen] = useState<Mentionable[]>([]);

  const matches = query
    ? people.filter((p) => p.name.toLowerCase().includes(query.text.toLowerCase())).slice(0, 8)
    : [];
  const open = matches.length > 0;

  const look = () => {
    const el = ref.current;
    if (!el) return;
    const caret = el.selectionStart ?? el.value.length;
    const before = el.value.slice(0, caret);
    const at = before.lastIndexOf("@");
    // A mention starts at the beginning or after a space, and has no line break in it yet.
    if (at >= 0 && (at === 0 || /\s/.test(before[at - 1] ?? "")) && !/[\n@]/.test(before.slice(at + 1))) {
      const text = before.slice(at + 1);
      if (text.length <= 40) {
        setQuery({ start: at, text });
        setActive(0);
        return;
      }
    }
    setQuery(null);
  };

  const choose = (p: Mentionable) => {
    const el = ref.current;
    if (!el || !query) return;
    const caret = el.selectionStart ?? el.value.length;
    const insert = `@${p.name} `;
    el.value = el.value.slice(0, query.start) + insert + el.value.slice(caret);
    const at = query.start + insert.length;
    el.setSelectionRange(at, at);
    el.focus();
    setChosen((list) => (list.some((x) => x.id === p.id) ? list : [...list, p]));
    setQuery(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % matches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a - 1 + matches.length) % matches.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      const p = matches[active];
      if (p) {
        e.preventDefault();
        choose(p);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setQuery(null);
    }
  };

  const shared = {
    id,
    name,
    ref,
    required,
    maxLength: 4000,
    placeholder,
    className,
    "aria-autocomplete": "list" as const,
    "aria-controls": listId,
    "aria-activedescendant": open ? `${listId}-${active}` : undefined,
    "aria-describedby": `${listId}-help`,
    onInput: look,
    onClick: look,
    onKeyDown,
    onBlur: () => setTimeout(() => setQuery(null), 150),
  };

  return (
    <div className="relative min-w-0 flex-1">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      {multiline ? <textarea rows={rows} {...shared} /> : <input {...shared} />}
      <span id={`${listId}-help`} className="sr-only">
        Type @ to mention someone who can see this review.
      </span>
      <span className="sr-only" aria-live="polite">
        {open
          ? `${matches.length} ${matches.length === 1 ? "person matches" : "people match"}. Use the arrow keys and Enter to choose.`
          : ""}
      </span>
      {chosen.map((p) => (
        <input key={p.id} type="hidden" name="mention" value={p.id} />
      ))}
      <div
        id={listId}
        role="listbox"
        aria-label="People you can mention"
        hidden={!open}
        className="absolute left-0 top-full z-30 mt-1 w-72 max-w-full rounded-xl border border-[#E7EBF1] bg-white p-1 shadow-[0_12px_30px_rgba(20,40,70,0.14)] dark:border-gray-700 dark:bg-gray-900"
      >
        {matches.map((p, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard is handled by the comment box (list under a text box)
          <div
            key={p.id}
            id={`${listId}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            // Pressing keeps focus in the box; the choice is made on letting go over the same person (a click), so
            // pressing and moving off before letting go chooses nobody (WCAG 2.2 2.5.2).
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(p)}
            className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ${
              i === active ? "bg-[#EEF4FC] dark:bg-[#1F2A3E]" : ""
            }`}
          >
            <span className="font-semibold">{p.name}</span>
            <span className="text-xs text-[#5B6574] dark:text-gray-400">{p.about}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A comment's text with each @mention of the given names highlighted. */
export function WithMentions({ text, names }: { text: string; names: string[] }) {
  if (names.length === 0) return <>{text}</>;
  const escaped = [...names]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(@(?:${escaped.join("|")}))`, "g"));
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("@") && names.includes(part.slice(1)) ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed text
          <strong key={i} className="font-semibold text-[#1F5BC0] dark:text-[#A9CBF2]">
            {part}
          </strong>
        ) : (
          part
        ),
      )}
    </>
  );
}
