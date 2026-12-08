import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { and, eq } from "drizzle-orm";
import { oauthConsent } from "~/db/schema";
import { MCP_PATH } from "~/server/auth";
import { claudePerson, refusalText } from "~/server/claude.server";
import { noteConnectionUsed } from "~/server/claude-connect.server";
import { serverFor } from "~/server/mcp-tools.server";
import type { AppServices } from "~/server/services";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/mcp";

/**
 * Claude's connection to the site (decision 0015, docs/features/admin-assistant.md). Each request carries an access
 * token from the site's own OAuth sign-in; the tools (app/server/mcp-tools.server.ts) then act as that person.
 */

/**
 * The site's signing keys, read in-process from its own key endpoint. A Cloudflare Worker cannot fetch its own
 * address, so checking a token by fetching the keys over the network failed there ("Jwks failed") while working
 * on a normal server. The verifier accepts a function in place of the address (better-auth's jwksFetch).
 */
export function localJwks(services: Pick<AppServices, "auth" | "baseURL">) {
  return async () => {
    const res = await services.auth.handler(new Request(`${services.baseURL}/api/auth/jwks`));
    if (!res.ok) throw new Error(`The site's signing keys could not be read (${res.status}).`);
    return (await res.json()) as { keys: Record<string, unknown>[] };
  };
}

async function handle(request: Request, services: AppServices) {
  const protectedHandler = requireMcpAuth(
    services.auth,
    async (req, claims) => {
      // A disconnected connection stops at once, even with an access token that has not yet expired. Connections
      // also end when the person's access ends or changes (app/server/claude-connect.server.ts, endClaudeConnections).
      const clientId = String(claims.azp ?? claims.client_id ?? "");
      const userId = String(claims.sub ?? "");
      const [approved] = await services.db
        .select({ id: oauthConsent.id })
        .from(oauthConsent)
        .where(and(eq(oauthConsent.clientId, clientId), eq(oauthConsent.userId, userId)))
        .limit(1);
      if (!approved)
        return new Response(
          JSON.stringify({ error: "invalid_token", error_description: "This connection has ended." }),
          {
            status: 401,
            headers: {
              "Content-Type": "application/json",
              "WWW-Authenticate": 'Bearer error="invalid_token"',
            },
          },
        );
      const who = await claudePerson(services, userId);
      if (!who.person)
        return new Response(
          JSON.stringify({ error: "forbidden", error_description: refusalText[who.refusal] }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        );
      const person = who.person;
      // For "Last used" on Connect Claude.
      await noteConnectionUsed(services.db, approved.id);
      return createMcpHandler(() => serverFor(services, person)).fetch(req);
    },
    {
      resource: `${services.baseURL}${MCP_PATH}`,
      jwksUrl: localJwks(services) as unknown as string,
    },
  );
  return protectedHandler(request);
}

export async function loader({ request, context }: Route.LoaderArgs) {
  return handle(request, context.get(servicesContext));
}

export async function action({ request, context }: Route.ActionArgs) {
  return handle(request, context.get(servicesContext));
}
