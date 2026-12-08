/**
 * Making and reading PDFs, the one place the site imports pdf-lib (docs/security/components.md, "Outside libraries
 * wrapped"). Only the parts the site uses are exposed: making certificates and learning records, and reading the
 * text of a course source.
 */
export {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  type PDFFont,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
  rgb,
  StandardFonts,
} from "pdf-lib";
