import { getPdfPageRegistryV1, normalizePdfPageRegistryV1 } from "./SCTDPdfPageRegistry.js";

const DEFAULT_TITLE = "Etude photovoltaique SCTD";

export function getDefaultPdfManifestV1() {
  const pages = getPdfPageRegistryV1().sort((a, b) => a.order - b.order);
  return {
    documentTitle: DEFAULT_TITLE,
    pages: pages.filter((page) => page.enabled !== false).map((page) => page.id)
  };
}

export function getPdfManifestPresetsV1() {
  return {
    full: getDefaultPdfManifestV1(),
    quoteOnly: {
      documentTitle: "Devis complet SCTD",
      pages: ["quote"]
    },
    studyOnly: {
      documentTitle: "Etude photovoltaique SCTD",
      pages: ["company-presentation", "project-summary", "layout-presentation", "production", "equipment", "finance"]
    }
  };
}

export function buildManifestFromRegistryV1(registry = [], title = DEFAULT_TITLE) {
  const normalized = normalizePdfPageRegistryV1(registry);
  return {
    documentTitle: title,
    pages: normalized
      .filter((page) => page.enabled !== false)
      .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
      .map((page) => page.id)
  };
}
