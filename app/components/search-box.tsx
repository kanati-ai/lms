import { useEffect, useId, useRef, useState } from "react";
import { Form, useFetcher, useNavigate } from "react-router";
import { KIcon } from "~/components/k-icons";
import { MIN_LETTERS, type SearchResults, searchLinks } from "~/config/search";

/**
 * The search box with suggestions as you type (docs/features/learner-journey.md, section 2): after two
 * letters, the person's courses, courses they may join and Help answers, grouped. Arrow keys move through
 * the suggestions, Enter opens one (or all results when none is chosen), Escape closes the list.
 */
type Option = { id: string; to: string; label: string; note: string; group: string };

function optionsOf(r: SearchResults | undefined, base: string): Option[] {
  if (!r) return [];
  const out: Option[] = searchLinks(r).map((o, i) => ({ ...o, id: `${base}-opt-${i}` }));
  if (r.q.length >= MIN_LETTERS)
    out.push({
      id: `${base}-opt-all`,
      to: `/search?q=${encodeURIComponent(r.q)}`,
      label: out.length ? "See all results" : `No suggestions. Search for “${r.q}”`,
      note: "",
      group: "",
    });
  return out;
}

export function SearchBox({
  className = "",
  initial = "",
  autoFocus = false,
  variant = "field",
}: {
  className?: string;
  initial?: string;
  autoFocus?: boolean;
  /** "bar": in the page frame's top bar, with the keyboard hint; "field": on a page. */
  variant?: "bar" | "field";
}) {
  const bar = variant === "bar";
  const base = useId().replace(/:/g, "");
  const fetcher = useFetcher<SearchResults>();
  const navigate = useNavigate();
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const q = value.trim();
  const options = q.length >= MIN_LETTERS && fetcher.data?.q === q ? optionsOf(fetcher.data, base) : [];
  const showing = open && options.length > 0;

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    // Closes when a click outside is let go, not as it is pressed (WCAG 2.5.2).
    const onOutside = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("click", onOutside);
    return () => document.removeEventListener("click", onOutside);
  }, []);

  const change = (v: string) => {
    setValue(v);
    setActive(-1);
    setOpen(true);
    if (timer.current) clearTimeout(timer.current);
    const t = v.trim();
    if (t.length < MIN_LETTERS) return;
    timer.current = setTimeout(() => fetcher.load(`/search?suggest=1&q=${encodeURIComponent(t)}`), 150);
  };
  const go = (o: Option) => {
    setOpen(false);
    navigate(o.to);
  };

  return (
    <div ref={wrap} className={`${bar ? "k-srchwrap" : "relative"} ${className}`}>
      <Form method="get" action="/search" role="search" aria-label="Site search" className="flex w-full">
        <label className={bar ? "k-srch" : "k-search"} style={bar ? undefined : { width: "100%" }}>
          <KIcon name="search" size={16} />
          <span className="sr-only">Search this site</span>
          <input
            id={`${base}-input`}
            name="q"
            type="search"
            autoComplete="off"
            // biome-ignore lint/a11y/noAutofocus: the search page opens ready to type, as people expect
            autoFocus={autoFocus}
            placeholder={bar ? "Search" : "Search courses and help"}
            role="combobox"
            aria-expanded={showing}
            aria-controls={`${base}-list`}
            aria-autocomplete="list"
            aria-activedescendant={showing && active >= 0 ? options[active]?.id : undefined}
            value={value}
            onChange={(e) => change(e.target.value)}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && options.length) {
                e.preventDefault();
                setOpen(true);
                setActive((a) => (a + 1) % options.length);
              } else if (e.key === "ArrowUp" && options.length) {
                e.preventDefault();
                setOpen(true);
                setActive((a) => (a <= 0 ? options.length - 1 : a - 1));
              } else if (e.key === "Escape") {
                if (showing) e.preventDefault();
                // In the top bar, Escape with nothing listed leaves the search field.
                else if (bar) e.currentTarget.blur();
                setOpen(false);
                setActive(-1);
              } else if (e.key === "Enter" && showing && active >= 0) {
                e.preventDefault();
                const o = options[active];
                if (o) go(o);
              }
            }}
          />
          {bar && (
            // The hint is for the eye; the shortcut itself is described in the guide to the page frame.
            <span className="k-kbd" aria-hidden="true">
              <kbd className="k-kcmd">⌘K</kbd>
              <kbd className="k-kctrl">Ctrl K</kbd>
            </span>
          )}
        </label>
      </Form>
      <div id={`${base}-list`} role="listbox" aria-label="Suggestions" hidden={!showing} className="k-sugg">
        {[...new Set(options.map((o) => o.group))].map((g) => {
          const gid = `${base}-g-${g.replace(/\W+/g, "-") || "all"}`;
          return (
            // biome-ignore lint/a11y/useSemanticElements: a group of options inside a listbox, as the combobox pattern needs
            <div
              key={gid}
              role="group"
              aria-labelledby={g ? gid : undefined}
              aria-label={g ? undefined : "More"}
            >
              {g && (
                <div id={gid} className="k-sugg-h">
                  {g}
                </div>
              )}
              {options
                .map((o, i) => ({ o, i }))
                .filter(({ o }) => o.group === g)
                .map(({ o, i }) => (
                  <div
                    key={o.id}
                    id={o.id}
                    role="option"
                    tabIndex={-1}
                    aria-selected={i === active}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => go(o)}
                    onKeyDown={() => undefined}
                    onMouseMove={() => setActive(i)}
                    className={o.group ? undefined : "k-sugg-all"}
                  >
                    <span className="min-w-0 break-words">{o.label}</span>
                    {o.note && <span className="k-hint shrink-0">{o.note}</span>}
                  </div>
                ))}
            </div>
          );
        })}
      </div>
      <p className="sr-only" aria-live="polite">
        {open && q.length >= MIN_LETTERS && fetcher.data?.q === q
          ? `${Math.max(0, options.length - 1)} suggestions`
          : ""}
      </p>
    </div>
  );
}
