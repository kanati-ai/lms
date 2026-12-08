import { DetailPage } from "~/components/detail-parts";
import { PhoneHead } from "~/components/kanati";
import { NotBuilt } from "~/components/not-built";

export type PlaceholderInfo = { title: string; description: string; arrives: string };

/** A page planned for later: its name, what it will do and when it arrives. */
export function AdminPlaceholder({ info }: { info: PlaceholderInfo }) {
  return (
    <DetailPage narrow>
      <PhoneHead title={info.title} />
      <h1 className="k-dp-h1">{info.title}</h1>
      <NotBuilt description={info.description} arrives={info.arrives} />
    </DetailPage>
  );
}
