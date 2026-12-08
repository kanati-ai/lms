import { index, layout, prefix, type RouteConfig, route } from "@react-router/dev/routes";

// A small route table for the help hint check's tests.
export default [
  index("routes/home.tsx"),
  layout("routes/layout.tsx", [
    route("learning", "routes/learning.tsx"),
    ...prefix("admin", [
      route("people", "routes/admin/people.tsx"),
      route("groups", "routes/admin/groups.tsx"),
      route("integrations/sso", "integrations/sso/page.tsx"),
    ]),
  ]),
] satisfies RouteConfig;
