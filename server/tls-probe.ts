import tls from "node:tls";

/**
 * Checks what a live address really accepts (ASVS 9.1.2, 9.1.3), by trying to connect to it the way an old or
 * careless client would: TLS 1.0, TLS 1.1, TLS 1.2 with weak methods, then TLS 1.2 and 1.3 with strong ones. Used by
 * `npm run tls:check` and `npm run doctor`, and kept apart so the tests can run it against servers of their own.
 */

export type ProbeResult = {
  test: string;
  accepted: boolean;
  version?: string;
  cipher?: string;
  error?: string;
};

type Attempt = { test: string; options: tls.ConnectionOptions; wanted: boolean; problem: string };

/** OpenSSL refuses to offer old versions and methods unless told to drop its own minimum. */
const ANYTHING = "DEFAULT:@SECLEVEL=0";

/** TLS 1.2 methods without forward secrecy, or with CBC block mode, or SHA-1: weak by current guidance. */
const WEAK_TLS12 = [
  "ECDHE-ECDSA-AES128-SHA",
  "ECDHE-RSA-AES128-SHA",
  "ECDHE-ECDSA-AES256-SHA",
  "ECDHE-RSA-AES256-SHA",
  "ECDHE-ECDSA-AES128-SHA256",
  "ECDHE-RSA-AES128-SHA256",
  "ECDHE-ECDSA-AES256-SHA384",
  "ECDHE-RSA-AES256-SHA384",
  "AES128-GCM-SHA256",
  "AES256-GCM-SHA384",
  "AES128-SHA",
  "AES256-SHA",
  "AES128-SHA256",
  "AES256-SHA256",
  "DES-CBC3-SHA",
].join(":");

const ATTEMPTS: Attempt[] = [
  {
    test: "TLS 1.0",
    options: { minVersion: "TLSv1", maxVersion: "TLSv1", ciphers: ANYTHING },
    wanted: false,
    problem: "TLS 1.0 is still accepted: raise the minimum TLS version to 1.2.",
  },
  {
    test: "TLS 1.1",
    options: { minVersion: "TLSv1.1", maxVersion: "TLSv1.1", ciphers: ANYTHING },
    wanted: false,
    problem: "TLS 1.1 is still accepted: raise the minimum TLS version to 1.2.",
  },
  {
    test: "TLS 1.2, weak methods",
    options: { minVersion: "TLSv1.2", maxVersion: "TLSv1.2", ciphers: `${WEAK_TLS12}:@SECLEVEL=0` },
    wanted: false,
    problem:
      "TLS 1.2 still accepts a weak method (no forward secrecy, CBC or SHA-1): allow only ECDHE with AES-GCM or ChaCha20-Poly1305.",
  },
  {
    test: "TLS 1.2, strong methods",
    options: {
      minVersion: "TLSv1.2",
      maxVersion: "TLSv1.2",
      ciphers:
        "ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256",
    },
    wanted: true,
    problem: "TLS 1.2 with strong methods is refused, so some current clients cannot connect.",
  },
  {
    test: "TLS 1.3",
    options: { minVersion: "TLSv1.3", maxVersion: "TLSv1.3" },
    wanted: true,
    problem: "TLS 1.3 is not offered: switch it on, as the strongest version.",
  },
];

function attempt(
  host: string,
  port: number,
  servername: string,
  options: tls.ConnectionOptions,
  timeoutMs: number,
): Promise<Omit<ProbeResult, "test">> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: Omit<ProbeResult, "test">) => {
      if (done) return;
      done = true;
      resolve(r);
      socket.destroy();
    };
    // Only what the server accepts is being asked here; the certificate is checked by the browser and the host.
    const socket = tls.connect({ host, port, servername, rejectUnauthorized: false, ...options }, () =>
      finish({
        accepted: true,
        version: socket.getProtocol() ?? "",
        cipher: socket.getCipher()?.name ?? "",
      }),
    );
    socket.on("error", (e: NodeJS.ErrnoException) => finish({ accepted: false, error: e.code ?? e.message }));
    socket.setTimeout(timeoutMs, () => finish({ accepted: false, error: "ETIMEDOUT" }));
  });
}

/** Network failures that mean the address was not reached at all, rather than that it refused a version. */
const UNREACHED = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

/**
 * Tries each version and set of methods against host:port, and says what is wrong. `problems` is empty when only
 * TLS 1.2 and 1.3 with strong methods are accepted.
 */
export async function probeTls(
  host: string,
  port = 443,
  o: { servername?: string; timeoutMs?: number } = {},
): Promise<{ results: ProbeResult[]; problems: string[] }> {
  const servername = o.servername ?? host;
  const timeoutMs = o.timeoutMs ?? 8000;
  const results: ProbeResult[] = [];
  const problems: string[] = [];
  for (const a of ATTEMPTS) {
    const r = { test: a.test, ...(await attempt(host, port, servername, a.options, timeoutMs)) };
    results.push(r);
    if (!r.accepted && r.error && UNREACHED.has(r.error)) {
      return {
        results,
        problems: [`${host}:${port} could not be reached (${r.error}), so its TLS was not checked.`],
      };
    }
    if (r.accepted !== a.wanted) problems.push(a.problem);
  }
  return { results, problems };
}
