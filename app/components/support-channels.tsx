import type { Channels } from "~/config/help";

/** The support channels that are switched on, as links (docs/features/learner-journey.md, section 9). */
export function SupportChannels({ c, compact = false }: { c: Channels; compact?: boolean }) {
  const items = [
    c.email && {
      key: "email",
      label: "Email",
      body: (
        <a href={`mailto:${c.email}`} className="wrap-anywhere">
          {c.email}
        </a>
      ),
      note: c.note,
    },
    c.phone && {
      key: "phone",
      label: "Phone",
      body: <a href={`tel:${c.phone.replace(/[^+0-9]/g, "")}`}>{c.phone}</a>,
      note: c.hours,
    },
    c.chatUrl && {
      key: "chat",
      label: "Live chat",
      body: (
        <a href={c.chatUrl} target="_blank" rel="noreferrer">
          Start a chat<span className="sr-only"> (opens in a new window)</span>
        </a>
      ),
      note: "",
    },
    c.forumUrl && {
      key: "forum",
      label: "Community forum",
      body: (
        <a href={c.forumUrl} target="_blank" rel="noreferrer">
          Ask the community<span className="sr-only"> (opens in a new window)</span>
        </a>
      ),
      note: "",
    },
  ].filter(Boolean) as { key: string; label: string; body: React.ReactNode; note: string }[];
  if (!items.length) return null;
  return (
    <dl
      className={`[&_a]:text-(--acct) [&_a]:underline ${compact ? "flex flex-wrap gap-x-6 gap-y-2 text-sm" : "space-y-3 text-sm"}`}
    >
      {items.map((it) => (
        <div key={it.key}>
          <dt className="font-semibold">{it.label}</dt>
          <dd>
            {it.body}
            {it.note && !compact && <span className="k-n2 block">{it.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
