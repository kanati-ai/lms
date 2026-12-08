import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

/**
 * A stand-in OpenID Connect login service on this computer, for the single sign-on tests (test plan section CL).
 * It publishes its details and keys, approves every sign-in at once as the person a test chooses, checks the
 * client's details, the return address and the PKCE verifier at its token address, and can be told to answer
 * wrongly: another issuer or audience, an expired or wrongly signed token, a wrong or missing nonce, or a refusal.
 */

export type Person = {
  /** How the person signed in, as RFC 8176's amr claim says it (such as ["pwd", "mfa"]). */
  amr?: string[];
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
};

export type Tamper = {
  iss?: string;
  aud?: string;
  expired?: boolean;
  badSignature?: boolean;
  nonce?: "wrong" | "missing";
  /** The token address refuses the client's details, as a login service does for a secret that has run out. */
  refuseClient?: boolean;
  /** The sign-in page answers with this error instead of a code. */
  authorizeError?: string;
};

export type StandIn = {
  issuer: string;
  clientId: string;
  clientSecret: string;
  person: Person;
  tamper: Tamper;
  /** The last authorisation request's parameters, and the last token request's form. */
  lastAuthorize: URLSearchParams | null;
  lastToken: URLSearchParams | null;
  /** DNS TXT records the stand-in's DNS-over-HTTPS answers: name → values. */
  txt: Map<string, string[]>;
  close(): Promise<void>;
};

const read = (req: IncomingMessage) =>
  new Promise<string>((done) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
    });
    req.on("end", () => done(body));
  });

const s256 = (v: string) => createHash("sha256").update(v).digest("base64url");

export async function startStandIn(
  port: number,
  o: { clientId?: string; clientSecret?: string } = {},
): Promise<StandIn> {
  const issuer = `http://127.0.0.1:${port}`;
  const keys = await generateKeyPair("RS256", { extractable: true });
  const other = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "stand-in-1", alg: "RS256", use: "sig" };
  const codes = new Map<
    string,
    { person: Person; nonce: string | null; challenge: string | null; redirect: string }
  >();
  let server: Server;
  const stand: StandIn = {
    issuer,
    clientId: o.clientId ?? "stand-in-client",
    clientSecret: o.clientSecret ?? "stand-in-secret-0123456789", // gitleaks:allow (made-up test value)
    person: { sub: "person-1", email: "ada@cl.example", email_verified: true, name: "Ada Lovelace" },
    tamper: {},
    lastAuthorize: null,
    lastToken: null,
    txt: new Map(),
    close: () => new Promise((done) => server.close(() => done())),
  };
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", issuer);
    const json = (status: number, body: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/.well-known/openid-configuration")
      return json(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        userinfo_endpoint: `${issuer}/userinfo`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
        code_challenge_methods_supported: ["S256"],
        scopes_supported: ["openid", "email", "profile"],
      });
    if (url.pathname === "/jwks") return json(200, { keys: [jwk] });
    if (url.pathname === "/authorize") {
      stand.lastAuthorize = url.searchParams;
      const redirect = url.searchParams.get("redirect_uri") ?? "";
      const state = url.searchParams.get("state") ?? "";
      const back = new URL(redirect);
      if (stand.tamper.authorizeError) {
        back.searchParams.set("error", stand.tamper.authorizeError);
        back.searchParams.set("state", state);
      } else {
        const code = randomUUID();
        codes.set(code, {
          person: { ...stand.person },
          nonce: url.searchParams.get("nonce"),
          challenge: url.searchParams.get("code_challenge"),
          redirect,
        });
        back.searchParams.set("code", code);
        back.searchParams.set("state", state);
      }
      res.statusCode = 302;
      res.setHeader("Location", back.toString());
      return res.end();
    }
    if (url.pathname === "/token" && req.method === "POST") {
      const form = new URLSearchParams(await read(req));
      stand.lastToken = form;
      const basic = req.headers.authorization?.startsWith("Basic ")
        ? Buffer.from(req.headers.authorization.slice(6), "base64")
            .toString()
            .split(":")
            .map(decodeURIComponent)
        : null;
      const id = basic?.[0] ?? form.get("client_id");
      const secret = basic?.[1] ?? form.get("client_secret");
      if (stand.tamper.refuseClient || id !== stand.clientId || secret !== stand.clientSecret)
        return json(401, { error: "invalid_client", error_description: "Client authentication failed" });
      const code = codes.get(form.get("code") ?? "");
      codes.delete(form.get("code") ?? "");
      if (!code || code.redirect !== form.get("redirect_uri")) return json(400, { error: "invalid_grant" });
      if (code.challenge && s256(form.get("code_verifier") ?? "") !== code.challenge)
        return json(400, { error: "invalid_grant", error_description: "PKCE verifier does not match" });
      const t = stand.tamper;
      const now = Math.floor(Date.now() / 1000);
      const claims: Record<string, unknown> = {
        email: code.person.email,
        ...(code.person.email_verified === undefined ? {} : { email_verified: code.person.email_verified }),
        ...(code.person.name ? { name: code.person.name } : {}),
        ...(code.person.amr ? { amr: code.person.amr } : {}),
      };
      if (t.nonce === "wrong") claims.nonce = "not-the-nonce-that-was-sent";
      else if (t.nonce !== "missing" && code.nonce) claims.nonce = code.nonce;
      const idToken = await new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: "stand-in-1" })
        .setIssuer(t.iss ?? issuer)
        .setAudience(t.aud ?? stand.clientId)
        .setSubject(code.person.sub)
        .setIssuedAt(t.expired ? now - 7200 : now)
        .setExpirationTime(t.expired ? now - 3600 : now + 600)
        .sign(t.badSignature ? other.privateKey : keys.privateKey);
      return json(200, {
        access_token: `at-${randomUUID()}`,
        token_type: "Bearer",
        expires_in: 600,
        id_token: idToken,
        scope: "openid email profile",
      });
    }
    if (url.pathname === "/userinfo") {
      // The same person as the last token, by its access token's existence only: enough for the tests.
      const p = stand.person;
      return json(200, {
        sub: p.sub,
        email: p.email,
        ...(p.email_verified === undefined ? {} : { email_verified: p.email_verified }),
        ...(p.name ? { name: p.name } : {}),
      });
    }
    if (url.pathname === "/dns-query") {
      const name = url.searchParams.get("name") ?? "";
      const values = stand.txt.get(name);
      if (!values) return json(200, { Status: 3, Answer: [] });
      return json(200, {
        Status: 0,
        Answer: values.map((v) => ({ name, type: 16, TTL: 60, data: `"${v}"` })),
      });
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  return stand;
}
