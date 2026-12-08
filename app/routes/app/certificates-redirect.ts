import { redirect } from "react-router";

// Certificates now live inside Record; the old address still works.
export function loader() {
  throw redirect("/record", 301);
}
