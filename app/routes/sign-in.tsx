import { redirect } from "react-router";
import type { Route } from "./+types/sign-in";

// Sign-in now happens on the landing page. Old links to /sign-in go there, keeping any message.
// Claude's connection (decision 0015) also sends people here, with its signed request: after signing in they
// carry on to approving the connection.
export function loader({ request }: Route.LoaderArgs) {
  const { search, searchParams } = new URL(request.url);
  if (searchParams.has("client_id") && searchParams.has("sig"))
    throw redirect(`/?next=${encodeURIComponent(`/connect/continue${search}`)}`);
  throw redirect(`/${search}`);
}
