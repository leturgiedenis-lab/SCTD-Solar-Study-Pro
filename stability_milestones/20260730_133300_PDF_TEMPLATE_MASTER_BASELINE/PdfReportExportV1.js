import { generatePdfReportDocumentV1 } from "./PdfReportEngineV1.js?cb=20260729-pdf-layout-v5";

function sanitizeFilePartV1(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")
    .toUpperCase();
}

export function buildPdfReportFileNameV1(reportData) {
  const name = sanitizeFilePartV1(reportData?.client?.fullName || "CLIENT");
  const reference = sanitizeFilePartV1(reportData?.project?.reference || "SCTD");
  return `SCTD_Etude_Photovoltaique_${name}_${reference}.pdf`;
}

export function estimatePdfSizeBytesV1(doc) {
  const arrayBuffer = doc.output("arraybuffer");
  return arrayBuffer.byteLength;
}

export async function generatePdfPreviewV1(reportData, options = {}) {
  const result = await generatePdfReportDocumentV1(reportData, options);
  const blob = result.doc.output("blob");
  const previewUrl = URL.createObjectURL(blob);
  const estimatedBytes = estimatePdfSizeBytesV1(result.doc);

  return {
    ...result,
    blob,
    previewUrl,
    estimatedBytes,
    filename: buildPdfReportFileNameV1(reportData)
  };
}

function triggerBrowserDownloadFromBlobV1(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export async function downloadPdfReportV1(reportData, options = {}) {
  const preview = await generatePdfPreviewV1(reportData, options);
  const canSaveWithJsPdf = typeof preview?.doc?.save === "function";

  if (canSaveWithJsPdf) {
    try {
      preview.doc.save(preview.filename);
      return preview;
    } catch (error) {
      console.warn("[PDF] doc.save a echoue, fallback blob", error);
    }
  }

  triggerBrowserDownloadFromBlobV1(preview.blob, preview.filename);
  return preview;
}

export function cleanupPdfPreviewUrlV1(url) {
  if (url) {
    URL.revokeObjectURL(url);
  }
}
