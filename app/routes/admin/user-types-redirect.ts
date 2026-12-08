import { redirect } from "react-router";

// User types moved to the People settings tab.
export function loader() {
  return redirect("/admin/people/settings");
}
