import { promises as dns } from "node:dns";
import http from "node:http";
import https from "node:https";
import { addressProblem, type HostProblem, hostProblem } from "./addresses";
import type { Sender } from "./send";

/**
 * The Node.js sender (decision 45): the name is looked up by the system's own resolver inside the connection, every
 * address it gives is checked, and the connection is made only to an address that passed, so a name that answers
 * differently the second time (DNS rebinding) can't lead it elsewhere. No redirects are followed (Node.js's https
 * never does), the whole send is given up after the timeout, and at most a little of the answer is read. Only the
 * Node.js entry point uses this file; Cloudflare uses fetch (send.ts).
 */

/** Looks a name up: every address, IPv4 and IPv6. */
export type AddressLookup = (host: string) => Promise<{ address: string; family: number }[]>;

const systemLookup: AddressLookup = (host) => dns.lookup(host, { all: true, verbatim: true });

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | { address: string; family: number }[],
  family?: number,
) => void;

export function nodeSender(lookupAddresses: AddressLookup = systemLookup): Sender {
  return (req, o) =>
    new Promise((done) => {
      const started = Date.now();
      const ms = () => Date.now() - started;
      const url = new URL(req.url);
      const host = url.hostname.replace(/^\[|\]$/g, "");
      const first = hostProblem(host);
      if (first && !(first === "loopback" && o.allowLocal)) {
        done({ kind: "refused", why: first, ms: ms() });
        return;
      }
      let refused: HostProblem | "not-found" | null = null;
      let timedOut = false;
      let code: number | null = null;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (refused) done({ kind: "refused", why: refused, ms: ms() });
        else if (code !== null) done({ kind: "answered", code, ms: ms() });
        else if (timedOut) done({ kind: "timeout", ms: ms() });
        else done({ kind: "unreachable", ms: ms() });
      };
      const lookup = (name: string, options: { all?: boolean }, callback: LookupCallback) => {
        lookupAddresses(name).then(
          (list) => {
            if (list.length === 0) {
              refused = "not-found";
              return callback(Object.assign(new Error("No address"), { code: "ENOTFOUND" }), "", 4);
            }
            for (const a of list) {
              const p = addressProblem(a.address);
              if (p && !(p === "loopback" && o.allowLocal)) {
                refused = p;
                return callback(Object.assign(new Error("Address refused"), { code: "EREFUSED" }), "", 4);
              }
            }
            const one = list[0] as { address: string; family: number };
            if (options.all) callback(null, list);
            else callback(null, one.address, one.family);
          },
          (error: NodeJS.ErrnoException) => callback(error, "", 4),
        );
      };
      const request = (url.protocol === "https:" ? https : http).request(
        url.href,
        {
          method: "POST",
          headers: { ...req.headers, "content-length": String(Buffer.byteLength(req.body)) },
          lookup: lookup as never,
          agent: false,
        },
        (res) => {
          code = res.statusCode ?? 0;
          let read = 0;
          res.on("data", (chunk: Buffer) => {
            read += chunk.length;
            if (read >= o.maxBytes) {
              res.destroy();
              finish();
            }
          });
          res.on("end", finish);
          res.on("close", finish);
          res.on("error", finish);
        },
      );
      const timer = setTimeout(() => {
        timedOut = true;
        request.destroy(new Error("Timed out"));
        finish();
      }, o.timeoutMs);
      request.on("error", finish);
      request.end(req.body);
    });
}
