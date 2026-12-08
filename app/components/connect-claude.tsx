/**
 * The look shared by the two screens a person sees when connecting their Claude app to the site (decision 0015,
 * docs/features/admin-assistant.md section 2): step 1 confirms who they are (the sign-in page), step 2 is where
 * they decide (the approval page). Same card, same steps bar, same reassurance; only the content differs.
 */

export const connectCard = "k-card w-full max-w-[480px] px-8 py-8";

const STEP_NAMES = ["confirm it's you", "decide"] as const;

export function ConnectSteps({ step }: { step: 1 | 2 }) {
  return (
    <div className="mb-4">
      <div className="mb-2 flex gap-2" aria-hidden="true">
        {[1, 2].map((n) => (
          <div
            key={n}
            className={`h-[5px] flex-1 rounded-full ${n <= step ? "bg-(--accf)" : "bg-(--fill)"}`}
          />
        ))}
      </div>
      <p className="text-[0.8125rem] text-(--tx2)">
        Step {step} of 2: {STEP_NAMES[step - 1]}
      </p>
    </div>
  );
}

export function SiteMark({ logoKey, className }: { logoKey: string; className: string }) {
  return logoKey ? (
    <img src={`/files/${logoKey}`} alt="" className={`${className} w-auto object-contain`} />
  ) : (
    <>
      <img src="/brand/kanati-mark-ink.svg" alt="" className={`${className} w-auto dark:hidden`} />
      <img src="/brand/kanati-mark-paper.svg" alt="" className={`${className} hidden w-auto dark:block`} />
    </>
  );
}

/** "Claude → the site": who is asking to connect to what. */
export function ConnectPair({ siteName, logoKey }: { siteName: string; logoKey: string }) {
  return (
    <p className="mb-5 flex flex-wrap items-center gap-2 rounded-xl bg-(--bg) px-3 py-3 text-sm font-semibold">
      <span>Claude</span>
      <span aria-hidden="true" className="font-normal text-(--tx2)">
        →
      </span>
      <span className="sr-only">connecting to</span>
      <SiteMark logoKey={logoKey} className="h-6" />
      <span>{siteName}</span>
    </p>
  );
}

export function Reassure({ title, items }: { title: string; items: string[] }) {
  const id = `reassure-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="mb-5 rounded-xl border border-(--acc) bg-(--accs) px-4 py-3">
      <h2 id={id} className="mb-1 text-sm font-semibold">
        {title}
      </h2>
      <ul className="space-y-2">
        {items.map((t) => (
          <li key={t} className="flex gap-2 text-sm text-(--tx2g)">
            <span aria-hidden="true" className="font-semibold text-(--ok)">
              ✓
            </span>
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
