export interface PdfFormField {
  name: string;
  kind: "text" | "select" | "radio" | "checkbox" | "unsupported";
  value: string | boolean;
  options: string[];
  readOnly: boolean;
  editable: boolean;
  reason?: string;
  maxLength?: number;
  multiline?: boolean;
}
export interface FillablePdf {
  fileName: string;
  digest: string;
  pageCount: number;
  fields: PdfFormField[];
  warnings: string[];
}
export interface PdfFormEdit {
  name: string;
  value: string | boolean;
}
export interface PdfExport {
  bytes: Uint8Array;
  fileName: string;
  verifiedFieldNames: string[];
}
export const fillablePdfLimits = Object.freeze({
  bytes: 5 * 1024 * 1024,
  pages: 20,
  fields: 60,
  characters: 2000,
  timeoutMs: 30_000,
});
export interface PdfRequest {
  bytes: Uint8Array;
  fileName: string;
  expectedDigest?: string;
  edits?: PdfFormEdit[];
}
