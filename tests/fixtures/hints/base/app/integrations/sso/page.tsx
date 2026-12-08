import { HelpHint } from "~/components/help-hint";
import "~/integrations/hints";

export default function Sso() {
  return (
    <fieldset>
      <legend>Who it covers</legend>
      <HelpHint id="sso.who" />
    </fieldset>
  );
}
