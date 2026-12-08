import { index, layout, prefix, type RouteConfig, route } from "@react-router/dev/routes";

// A small route table for the documentation checks' tests.
export default [
  index("routes/home.tsx"),
  // A page of the Integrations package.
  route("sso/:slug/start", "integrations/sso/start.ts"),
  layout("routes/layout.tsx", [
    ...prefix("admin", [
      index("routes/admin/index.tsx"),
      route("people", "routes/admin/people.tsx"),
      route("people/export", "routes/admin/people-export.ts"),
      route("integrations/sso", "integrations/sso/page.tsx"),
    ]),
  ]),
] satisfies RouteConfig;
