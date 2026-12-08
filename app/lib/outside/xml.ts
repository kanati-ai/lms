/**
 * The XML parser, the one place the site imports fast-xml-parser (docs/security/components.md, "Outside libraries
 * wrapped"). Only the parser is exposed; course package manifests and organisation sign-in answers use it.
 */
export { XMLParser } from "fast-xml-parser";
