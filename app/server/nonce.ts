import { createContext as reactContext, useContext } from "react";
import { createContext } from "react-router";

/**
 * The one-off code (nonce) a page's scripts carry, so the content security policy can refuse every other script
 * (app/server/security.ts). The host makes a new one for each answer and puts it in the request's context; the
 * server's rendering (app/entry.server.tsx) hands it to React Router's own scripts and to the page through
 * `PageNonce`. In the browser there is none: the browser hides it once the page has been read.
 */
export const nonceContext = createContext<string | null>(null);

export const PageNonce = reactContext<string | undefined>(undefined);

/** The page's one-off code while it is drawn on the server; undefined in the browser. */
export const usePageNonce = () => useContext(PageNonce);
