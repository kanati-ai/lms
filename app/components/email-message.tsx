import { type ReactNode, useRef } from "react";
import { useSettingControl } from "~/components/settings-form";

/**
 * The parts an email's page is built from as a settings form (docs/features/notifications-and-email-log.md): the
 * message, with the details filled in for each person that can be put where the cursor is, and the sample email as
 * a person would get it, which follows the wording as it is typed.
 */

/** The message, inside its row: the text, then the details filled in for each person. */
export function MessageField({ placeholders }: { placeholders: { key: string; help: string }[] }) {
  const c = useSettingControl();
  const box = useRef<HTMLTextAreaElement>(null);
  const insert = (p: string) => {
    const el = box.current;
    if (!el) return;
    const text = `{${p}}`;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    c.set(el.value.slice(0, start) + text + el.value.slice(end));
    // Once the page shows the new message, the cursor goes after what was put in.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  };
  const helpId = `${c.id}-details`;
  return (
    <div>
      <textarea
        id={c.id}
        name={c.name}
        ref={box}
        rows={12}
        maxLength={5000}
        value={c.value}
        onChange={(e) => c.set(e.target.value)}
        aria-invalid={c.invalid ? true : undefined}
        aria-describedby={[c.describedBy, helpId].filter(Boolean).join(" ")}
        className="k-field st-area leading-relaxed"
      />
      <p id={helpId} className="k-hint mt-2 mb-2">
        Details filled in for each person (choose one to put it where the cursor is in the message):
      </p>
      <ul className="flex flex-wrap gap-2">
        {placeholders.map((p) => (
          <li key={p.key}>
            <button
              type="button"
              onClick={() => insert(p.key)}
              title={p.help}
              aria-label={`Insert {${p.key}}: ${p.help}`}
              className="k-pill font-mono text-xs!"
            >
              {`{${p.key}}`}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The sample email, a group of its own under the form: its subject and its text, on white whichever theme the page
 * is in, as it arrives. `html` must come from the email renderer, which escapes the text: no markup can come from the
 * wording. `note` says what the sample shows; `children` are rows under it (a test to send).
 */
export function EmailSample({
  subject,
  html,
  note,
  children,
}: {
  subject: string;
  html: string;
  note: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section aria-labelledby="sample-h" className="st-grp" data-sample="">
      <div className="st-gh">
        <h2 id="sample-h">What Sam Sample would get</h2>
      </div>
      <div className="st-gnote">
        <p>{note}</p>
      </div>
      <div className="px-3 pb-3">
        <div className="overflow-hidden rounded-xl border-[0.5px] border-(--sep) bg-white text-[#1d1d1f]">
          <p className="border-b-[0.5px] border-black/10 bg-[#f5f5f7] px-4 py-2 font-semibold">{subject}</p>
          <div
            className="space-y-3 px-4 py-3 leading-relaxed [&_a]:break-all"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: escaped by the email renderer (emailBody)
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </div>
      </div>
      {children}
    </section>
  );
}
