import { generatePdfReportDocumentV1 } from "./PdfReportEngineV1.js?cb=20260730-pdf-rebuild-v112-hotfix1";
import {
  getPdfPageRegistryV1,
  normalizePdfPageRegistryV1,
  getDefaultPdfManifestV1,
  getPdfManifestPresetsV1,
  buildManifestFromRegistryV1,
  validateModulesForManifestV1,
  generatePdfFromManifestV1,
  generatePdfForModuleV1
} from "./document/index.js?cb=20260730-pdf-rebuild-v112-hotfix1";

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

export function listPdfPageModulesV1() {
  return getPdfPageRegistryV1();
}

export function normalizePdfModulesV1(registry = []) {
  return normalizePdfPageRegistryV1(registry);
}

export function getPdfManifestDefaultsV1() {
  return getPdfManifestPresetsV1();
}

export function getDefaultPdfManifestConfigV1() {
  return getDefaultPdfManifestV1();
}

export function buildPdfManifestFromRegistryV1(registry = [], title) {
  return buildManifestFromRegistryV1(registry, title);
}

export function validatePdfModulesFromManifestV1(reportData, manifest, options = {}) {
  return validateModulesForManifestV1(reportData, manifest, options.registry);
}

export async function generatePdfPreviewFromManifestV1(reportData, manifest, options = {}) {
  const result = await generatePdfFromManifestV1(reportData, manifest, options);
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

export async function generatePdfPreviewForModuleV1(reportData, moduleId, options = {}) {
  const result = await generatePdfForModuleV1(reportData, moduleId, options);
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

export async function downloadPdfReportFromManifestV1(reportData, manifest, options = {}) {
  const preview = await generatePdfPreviewFromManifestV1(reportData, manifest, options);
  triggerBrowserDownloadFromBlobV1(preview.blob, preview.filename);
  return preview;
}

export async function downloadPdfModuleReportV1(reportData, moduleId, options = {}) {
  const preview = await generatePdfPreviewForModuleV1(reportData, moduleId, options);
  triggerBrowserDownloadFromBlobV1(preview.blob, preview.filename);
  return preview;
}

export function cleanupPdfPreviewUrlV1(url) {
  if (url) {
    URL.revokeObjectURL(url);
  }
}
