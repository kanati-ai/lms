import { accountTile } from "~/components/learner-tiles";
import type { FrameHandle } from "~/lib/frame";

export const handle: FrameHandle = { title: "Language", frame: { title: "heading" } };

export function meta() {
  return [{ title: "Language" }];
}

export default function Language() {
  return (
    <fieldset className="k-acc-fs">
      <legend className="sr-only">Language</legend>
      <div className={accountTile}>
        <label className="k-acc-pick">
          <input type="radio" name="language" value="en-GB" defaultChecked className="h-4 w-4" />
          English (UK)
        </label>
        <p className="k-acc-small">
          English (UK) is the only language available. Other languages can be added later.
        </p>
      </div>
    </fieldset>
  );
}
