import { HelpHint } from "~/components/help-hint";

/** Shown by People: its hint is reached through the page's imports. */
export function AddForm(_: { kinds: unknown }) {
  return (
    <div>
      Email address <HelpHint id="people.add-email" />
    </div>
  );
}
