/**
 * Unzipping and inflating, the one place the site imports fflate (docs/security/components.md, "Outside libraries
 * wrapped"). Only the three parts the site uses are exposed: unzipping a course package in the browser, unzipping a
 * course source on the server, and inflating an organisation sign-in request and a PDF's streams.
 */
export { inflateSync, Unzlib, unzipSync } from "fflate";
