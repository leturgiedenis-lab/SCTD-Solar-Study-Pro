import { generatePdfReportDocumentV1 } from "../PdfReportEngineV1.js?cb=20260730-pdf-template-v110";
import { getPdfPageRegistryMapV1, normalizePdfPageRegistryV1 } from "./SCTDPdfPageRegistry.js";
import { buildManifestFromRegistryV1, getDefaultPdfManifestV1 } from "./SCTDPdfManifest.js";

const LEGACY_OPTION_KEYS = Object.freeze([
  "cover",
  "projectSummary",
  "layout",
  "production",
  "finance",
  "quotation",
  "electricalDiagram",
  "equipment",
  "warranties",
  "terms",
  "annexes"
]);

function buildDisabledReportOptions() {
  return Object.fromEntries(LEGACY_OPTION_KEYS.map((key) => [key, false]));
}

function resolveManifestPages(manifest = null, registry = null) {
  if (manifest && Array.isArray(manifest.pages) && manifest.pages.length > 0) {
    return [...manifest.pages];
  }
  if (Array.isArray(registry) && registry.length > 0) {
    return buildManifestFromRegistryV1(registry).pages;
  }
  return getDefaultPdfManifestV1().pages;
}

function buildReportOptionsFromModules(pageIds = []) {
  const registryMap = getPdfPageRegistryMapV1();
  const reportOptions = buildDisabledReportOptions();

  pageIds.forEach((pageId) => {
    const page = registryMap.get(pageId);
    if (!page || !page.reportOptions) {
      return;
    }
    Object.entries(page.reportOptions).forEach(([optionKey, enabled]) => {
      if (enabled) {
        reportOptions[optionKey] = true;
      }
    });
  });

  return reportOptions;
}

function buildModuleValidation(module, reportData) {
  const pageData = module.getPageData(reportData);
  const validation = module.validatePageData(pageData);
  const estimatedPageCount = module.estimatePageCount(pageData);
  return {
    id: module.id,
    pageData,
    validation,
    estimatedPageCount
  };
}

export function validateModulesForManifestV1(reportData, manifest = null, registry = null) {
  const pageIds = resolveManifestPages(manifest, registry);
  const map = getPdfPageRegistryMapV1();
  return pageIds
    .map((id) => map.get(id))
    .filter(Boolean)
    .map((module) => buildModuleValidation(module, reportData));
}

export async function generatePdfFromManifestV1(reportData, manifest = null, options = {}) {
  const pageIds = resolveManifestPages(manifest, options.registry);
  const reportOptions = buildReportOptionsFromModules(pageIds);
  const payload = {
    ...reportData,
    reportOptions
  };

  const result = await generatePdfReportDocumentV1(payload, options);

  return {
    ...result,
    manifest: {
      documentTitle: manifest?.documentTitle || "Etude photovoltaique SCTD",
      pages: pageIds
    },
    modulesIncluded: pageIds
  };
}

export async function generatePdfForModuleV1(reportData, moduleId, options = {}) {
  const registry = normalizePdfPageRegistryV1(options.registry || []);
  const module = registry.find((page) => page.id === moduleId);
  if (!module) {
    throw new Error(`Module PDF inconnu: ${moduleId}`);
  }

  return generatePdfFromManifestV1(reportData, {
    documentTitle: module.label,
    pages: [module.id]
  }, options);
}
