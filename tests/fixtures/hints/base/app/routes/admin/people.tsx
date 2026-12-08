import { HelpHint } from "~/components/help-hint";
import { AddForm } from "../../components/add-form";
import type { Kinds } from "../../components/kinds";

export default function People({ kinds }: { kinds: Kinds }) {
  return (
    <div>
      <h1>People</h1>
      <HelpHint id="people.status" />
      <AddForm kinds={kinds} />
    </div>
  );
}
