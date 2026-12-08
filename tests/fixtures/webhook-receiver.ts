import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";

/**
 * A stand-in system receiving webhooks on this computer, for the webhook tests (test plan section CM). It keeps
 * every message it is sent, checks each one's Standard Webhooks signature against the secret a test gives it (with
 * Node.js's own HMAC, apart from the site's code, as a receiver would), and can be told to answer wrongly: another
 * response code, slowly, with a redirect, or with a large body.
 */

export type Received = {
  path: string;
  headers: Record<string, string>;
  body: string;
  /** True when the signature checked out against `secret`. */
  signed: boolean;
};

export type Behaviour = {
  /** The response code to answer with (200 unless set). */
  status?: number;
  /** Wait this long before answering. */
  delayMs?: number;
  /** Answer 302 to this address. */
  redirectTo?: string;
  /** Answer with a body of this many bytes, slowly, in pieces. */
  bigBody?: number;
};

export type Receiver = {
  url: string;
  received: Received[];
  /** The signing secret to check messages against. */
  secret: string;
  behave: Behaviour;
  /** Bytes of a big body actually written before the site stopped reading. */
  bigSent: number;
  close(): Promise<void>;
};

/** The Standard Webhooks check, as a receiver does it: any v1 signature over id.timestamp.body, five minutes' leeway. */
export function checkSignature(secret: string, headers: Record<string, string>, body: string): boolean {
  const id = headers["webhook-id"] ?? "";
  const ts = headers["webhook-timestamp"] ?? "";
  if (!secret.startsWith("whsec_") || !id || !/^\d+$/.test(ts)) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest();
  return (headers["webhook-signature"] ?? "")
    .split(" ")
    .filter((s) => s.startsWith("v1,"))
    .some((s) => {
      const got = Buffer.from(s.slice(3), "base64");
      return got.length === expected.length && timingSafeEqual(got, expected);
    });
}

const read = (req: IncomingMessage) =>
  new Promise<string>((done) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
    });
    req.on("end", () => done(body));
  });

export async function startReceiver(port: number): Promise<Receiver> {
  let server: Server;
  const r: Receiver = {
    url: `http://127.0.0.1:${port}/hooks`,
    received: [],
    secret: "",
    behave: {},
    bigSent: 0,
    close: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
  server = createServer(async (req, res) => {
    const body = await read(req);
    const headers = Object.fromEntries(
      Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v ?? "")]),
    );
    const signed = r.secret ? checkSignature(r.secret, headers, body) : false;
    r.received.push({ path: req.url ?? "/", headers, body, signed });
    const b = r.behave;
    if (b.delayMs) await new Promise((done) => setTimeout(done, b.delayMs));
    if (res.destroyed) return;
    if (b.redirectTo) {
      res.statusCode = 302;
      res.setHeader("Location", b.redirectTo);
      res.end();
      return;
    }
    res.statusCode = b.status ?? 200;
    if (b.bigBody) {
      const piece = Buffer.alloc(16 * 1024, "x");
      r.bigSent = 0;
      const more = () => {
        if (res.destroyed || r.bigSent >= (b.bigBody ?? 0)) return void res.end();
        r.bigSent += piece.length;
        res.write(piece);
        setTimeout(more, 20);
      };
      more();
      return;
    }
    res.end("ok");
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  return r;
}
