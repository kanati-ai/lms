import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { kanatiAddons } from "./scripts/addons-plugin.ts";
import { kanatiHints } from "./scripts/hints-plugin.ts";
import { kanatiStaticHeaders } from "./scripts/static-headers-plugin.ts";

// One codebase, two builds: a Node.js server (default) or a Cloudflare Worker (BUILD_TARGET=cloudflare).
const target = process.env.BUILD_TARGET === "cloudflare" ? "cloudflare" : "node";

export default defineConfig({
  environments:
    target === "node" ? { ssr: { build: { rollupOptions: { input: "./server/app.ts" } } } } : undefined,
  plugins: [
    ...(target === "cloudflare"
      ? [
          cloudflare({
            viteEnvironment: { name: "ssr" },
            // An installed site's own settings (scripts/install-site.ts); otherwise wrangler.jsonc.
            configPath: process.env.KANATI_SITE_CONFIG || undefined,
          }),
          // The protections the site's pages carry, for the built files Cloudflare serves itself.
          kanatiStaticHeaders(),
        ]
      : []),
    // The site's add-ons, from its `addons` folder (or KANATI_ADDONS_DIR), built in for both targets.
    kanatiAddons(),
    // The help hint registry (docs/hints, decision 49), read here and built in as plain data.
    kanatiHints(),
    tailwindcss(),
    reactRouter(),
  ],
  resolve: {
    tsconfigPaths: true,
  },
  // Other copies of the project kept inside this folder (helpers' worktrees under .claude) are not this site: a
  // change in one must not reload this development server in the middle of a test.
  server: { watch: { ignored: ["**/.claude/**"] } },
  // Loaded only on the import screen and the course editor (SCORM packages); prepared up front so the
  // development server doesn't reload mid-session.
  optimizeDeps: {
    include: [
      "papaparse",
      "read-excel-file/browser",
      "write-excel-file/browser",
      "fflate",
      "fast-xml-parser",
    ],
  },
});
