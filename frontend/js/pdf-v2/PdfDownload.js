import { triggerPdfDownload } from "./PdfAssets.js";

export function finalizePdfDownload(result = {}) {
  if (result?.pdfBlob instanceof Blob) {
    triggerPdfDownload(result.pdfBlob, result.filename || "SCTD_Rapport.pdf");
  }
  return result;
}