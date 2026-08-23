function sanitizeFilePart(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")
    .toUpperCase();
}

function formatFileDateToken(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return new Date().toISOString().slice(0, 10).replace(/-/g, "");
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 10).replace(/-/g, "");
  }

  if (/^\d{2}\/\d{2}\/\d{4}/.test(raw)) {
    const [day, month, year] = raw.slice(0, 10).split("/");
    return `${year}${month}${day}`;
  }

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10).replace(/-/g, "");
  }

  return sanitizeFilePart(raw) || new Date().toISOString().slice(0, 10).replace(/-/g, "");
}

export function buildPdfFileName(viewModel = {}) {
  const lastName = sanitizeFilePart(viewModel?.client?.lastName || "NOM");
  const firstName = sanitizeFilePart(viewModel?.client?.firstName || "PRENOM");
  const reference = sanitizeFilePart(viewModel?.document?.reference || viewModel?.project?.reference || "SCTD");
  const batteryReference = sanitizeFilePart(viewModel?.storageQuote?.number || `${reference}-B`);
  const dateToken = formatFileDateToken(viewModel?.quote?.date || viewModel?.document?.generatedAt || "");
  const documentType = String(viewModel?.document?.type || "").trim().toLowerCase();
  if (documentType === "quote-solar") {
    return `DEVIS-PV-${reference}-${dateToken}.pdf`;
  }
  if (documentType === "quote-battery") {
    return `DEVIS-BATTERIE-${batteryReference}-${dateToken}.pdf`;
  }
  return `SCTD_RAPPORT_${lastName}_${firstName}_${reference}_${dateToken}.pdf`;
}

export function createPdfBlobUrl(blob) {
  return URL.createObjectURL(blob);
}

export function revokePdfBlobUrl(url) {
  if (url) {
    URL.revokeObjectURL(url);
  }
}

export function triggerPdfDownload(blob, filename) {
  const url = createPdfBlobUrl(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => revokePdfBlobUrl(url), 1500);
}