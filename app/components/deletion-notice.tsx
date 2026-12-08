import { Link } from "react-router";

/** A notice of open requests to delete an account, each linking to the person's page. */
export function DeletionNotice({
  requests,
}: {
  requests: { userId: string; name: string; requestedAt: string }[];
}) {
  if (requests.length === 0) return null;
  return (
    <div role="status" className="k-note k-note-bad">
      <p className="font-semibold">
        {requests.length === 1 ? "1 person has" : `${requests.length} people have`} asked for their account to
        be deleted.
      </p>
      <ul className="mt-1 flex flex-wrap gap-x-4">
        {requests.slice(0, 20).map((r) => (
          <li key={r.userId}>
            <Link to={`/admin/people/${r.userId}`} className="k-lnk">
              {r.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
