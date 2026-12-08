/**
 * The browser's side of passkeys (app/server/passkeys.server.ts): turns the site's options into what
 * navigator.credentials expects, and the key's answer back into JSON the site checks.
 */

const toBytes = (b64url: string) =>
  Uint8Array.from(atob(b64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const toText = (buffer: ArrayBuffer | null) => {
  if (!buffer) return null;
  let s = "";
  for (const b of new Uint8Array(buffer)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

type Listed = { type: "public-key"; id: string };

/** Whether this browser can use passkeys at all. */
export const passkeysWork = () => typeof window !== "undefined" && "PublicKeyCredential" in window;

/** Makes a new key from the site's creation options, and returns its answer as JSON text. */
export async function createPasskey(options: {
  challenge: string;
  user: { id: string; name: string; displayName: string };
  excludeCredentials: Listed[];
  [k: string]: unknown;
}): Promise<string> {
  const made = (await navigator.credentials.create({
    publicKey: {
      ...(options as unknown as PublicKeyCredentialCreationOptions),
      challenge: toBytes(options.challenge),
      user: { ...options.user, id: toBytes(options.user.id) },
      excludeCredentials: options.excludeCredentials.map((c) => ({ type: c.type, id: toBytes(c.id) })),
    },
  })) as PublicKeyCredential | null;
  if (!made) throw new Error("No key was made.");
  const r = made.response as AuthenticatorAttestationResponse;
  return JSON.stringify({
    id: made.id,
    rawId: toText(made.rawId),
    type: made.type,
    response: { clientDataJSON: toText(r.clientDataJSON), attestationObject: toText(r.attestationObject) },
  });
}

/** Asks for a key with the site's request options, and returns its answer as JSON text. */
export async function askPasskey(options: {
  challenge: string;
  allowCredentials: Listed[];
  [k: string]: unknown;
}): Promise<string> {
  const got = (await navigator.credentials.get({
    publicKey: {
      ...(options as unknown as PublicKeyCredentialRequestOptions),
      challenge: toBytes(options.challenge),
      allowCredentials: options.allowCredentials.map((c) => ({ type: c.type, id: toBytes(c.id) })),
    },
  })) as PublicKeyCredential | null;
  if (!got) throw new Error("No key was used.");
  const r = got.response as AuthenticatorAssertionResponse;
  return JSON.stringify({
    id: got.id,
    rawId: toText(got.rawId),
    type: got.type,
    response: {
      clientDataJSON: toText(r.clientDataJSON),
      authenticatorData: toText(r.authenticatorData),
      signature: toText(r.signature),
      userHandle: toText(r.userHandle),
    },
  });
}

/** What to tell someone when the browser stopped (they closed the prompt, or the key wasn't there). */
export const passkeyStopped = (e: unknown) =>
  (e as { name?: string })?.name === "NotAllowedError"
    ? "The passkey wasn't used. Try again, or use another way."
    : (e as { name?: string })?.name === "InvalidStateError"
      ? "That key is already added."
      : "Your browser couldn't use a passkey here. Try again, or use another way.";
