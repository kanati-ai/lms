import { Link } from "react-router";
import { Popup, usePopupClose } from "~/components/popup";

/** Where each person's own record of what their AI has sent is (decision 0071). */
export const CLAUDE_SENT = "/admin/claude/sent";

/**
 * "What Kanati receives from your Claude" (decision 0071, docs/claude-privacy.md): the exact list of what can arrive
 * from a person's own Claude, and that their conversation cannot. Shown under "What your Claude sends" and beside the switch
 * that turns connections on.
 */
export function ClaudeReceives() {
  // Inside the pop-up, following the link closes it first, so the page is not left locked.
  const close = usePopupClose();
  return (
    <div className="space-y-3" data-claude-receives="">
      <p>
        Your conversation with Claude stays in your Claude app. The site receives only the work you ask Claude
        to send, and checks everything on arrival.
      </p>
      <h3 className="font-semibold">What can arrive</h3>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          Drafts for a course you are building: the brief, the outline, a page's blocks, questions, the card
          wording and an icon. Nothing in the course changes until you keep a draft.
        </li>
        <li>
          With a draft, a short note on what to check, such as where each fact came from (500 characters at
          most).
        </li>
        <li>Changes Claude prepares for you to check and save: enrolments, settings, people and groups.</li>
        <li>A course request marked done.</li>
      </ul>
      <h3 className="font-semibold">What cannot arrive</h3>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          Your conversation with Claude, a summary of it, your messages or Claude's reasoning. Anything that
          looks like a conversation is refused.
        </li>
        <li>
          Personal details, such as email addresses, phone numbers and postcodes. The one exception is the
          email address of someone you ask Claude to enrol, add or change.
        </li>
      </ul>
      <h3 className="font-semibold">What happens to it</h3>
      <ul className="list-disc space-y-1 pl-5">
        <li>Drafts are seen only by you. A draft you discard is deleted at once.</li>
        <li>The site's logs note that something arrived and its size, never what it said.</li>
        <li>
          Everything your Claude sends is listed, with what became of it, in{" "}
          <Link to={CLAUDE_SENT} className="k-lnk" onClick={close}>
            What your Claude has sent
          </Link>
          .
        </li>
      </ul>
    </div>
  );
}

function CloseButton() {
  const close = usePopupClose();
  return (
    <div className="k-dlg-f">
      <button type="button" className="k-btn k-btn-alt" onClick={close}>
        Close
      </button>
    </div>
  );
}

/** The button that opens the explanation in the site's own pop-up. */
export function ClaudeReceivesPopup({ className = "k-lnk inline-block py-1" }: { className?: string }) {
  return (
    <Popup
      label="What Kanati receives from your Claude"
      openerClassName={className}
      openerAttrs={{ "data-claude-receives-open": "" }}
      title="What Kanati receives from your Claude"
    >
      <ClaudeReceives />
      <CloseButton />
    </Popup>
  );
}
