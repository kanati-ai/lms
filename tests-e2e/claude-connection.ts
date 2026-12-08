import { createHash, randomBytes } from "node:crypto";
import { baseURL } from "../playwright.config";
import { passCheck } from "./check";
import { linkIn, signInEmailsTo } from "./helpers";
import { type APIRequestContext, type Browser, expect } from "./ready";

/**
 * Claude's app connecting to the site as a person, and calling the site's tools as that person's Claude: shared by
 * the browser tests of the course builder's work with Claude (sections AX and EK of the test plan).
 */

const CALLBACK = "http://127.0.0.1:3299/callback";
const b64url = (b: Buffer) => b.toString("base64url");

/** Claude's app registers, the person signs in by emailed link and approves, and the app is given a token. */
export async function connectClaude(browser: Browser, request: APIRequestContext, address: string) {
  const meta = await (await request.get("/.well-known/oauth-protected-resource")).json();
  const issuer = new URL(meta.authorization_servers[0] as string);
  const server = await (
    await request.get(`/.well-known/oauth-authorization-server${issuer.pathname.replace(/\/$/, "")}`)
  ).json();
  const reg = await request.post(server.registration_endpoint, {
    data: {
      client_name: "Claude",
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  });
  const clientId = (await reg.json()).client_id as string;
  const verifier = b64url(randomBytes(32));
  const authorize = new URL(server.authorization_endpoint);
  for (const [k, v] of Object.entries({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    code_challenge: b64url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
    state: "ax",
    scope: "openid offline_access",
    resource: `${baseURL}/mcp`,
  }))
    authorize.searchParams.set(k, v);
  const context = await browser.newContext();
  const page = await context.newPage();
  let code = "";
  await page.route(`${CALLBACK}**`, async (route) => {
    code = new URL(route.request().url()).searchParams.get("code") ?? "";
    await route.fulfill({ status: 200, body: "Connected" });
  });
  await page.goto(authorize.toString());
  // Sign-in emails only are counted: the notice of an earlier sign-in ("New sign-in to…") is sent a little after
  // that sign-in, and on a busy machine it reached the same address in the same moment as this link, so a count of
  // every email went up by two and the wait for "one more" never ended (EK8).
  const before = signInEmailsTo(address).length;
  await page.getByLabel("Email address").fill(address);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect.poll(() => signInEmailsTo(address).length).toBe(before + 1);
  await page.goto(linkIn(signInEmailsTo(address).at(-1) as ReturnType<typeof signInEmailsTo>[number]));
  await passCheck(page, address);
  await expect(page).toHaveURL(/\/connect\/approve/);
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect.poll(() => code).not.toBe("");
  const tokens = await (
    await request.post(server.token_endpoint, {
      form: {
        grant_type: "authorization_code",
        code,
        redirect_uri: CALLBACK,
        client_id: clientId,
        code_verifier: verifier,
        resource: `${baseURL}/mcp`,
      },
    })
  ).json();
  await context.close();
  return tokens.access_token as string;
}

/** Calls one of the site's tools as the connected Claude, and returns what it said. */
export async function claudeTool(request: APIRequestContext, token: string, name: string, args: object) {
  const r = await request.post("/mcp", {
    data: { jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name, arguments: args } },
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      "MCP-Protocol-Version": "2025-06-18",
    },
  });
  const text = await r.text();
  const json = text.startsWith("{")
    ? JSON.parse(text)
    : JSON.parse((text.match(/^data: (.*)$/m) ?? ["", "{}"])[1] as string);
  expect(json.result?.isError, `${name}: ${JSON.stringify(json).slice(0, 400)}`).toBe(false);
  return json.result.content[0].text as string;
}
