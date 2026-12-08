/**
 * QR codes, the one place the site imports qrcode-generator (docs/security/components.md, "Outside libraries
 * wrapped"). The codes are drawn by the site itself, never fetched as images.
 */
export { default as qrcode } from "qrcode-generator";
