import { CompanyPresentationPdfRenderer } from "../pages/company/CompanyPresentationPdfRenderer.js";
import { LayoutPresentationPdfRenderer } from "../pages/layout/LayoutPresentationPdfRenderer.js";
import { ProductionPdfRenderer } from "../pages/production/ProductionPdfRenderer.js";
import { FinancialPdfRenderer } from "../pages/finance/FinancialPdfRenderer.js";
import { QuotePdfRenderer } from "../pages/quote/QuotePdfRenderer.js";
import { AnnexesPdfRenderer } from "../pages/annexes/AnnexesPdfRenderer.js";

function createModuleV1(config) {
  return {
    ...config,
    getPageData(reportData = {}) {
      return reportData;
    },
    validatePageData() {
      return { valid: true, warnings: [] };
    },
    estimatePageCount() {
      return 1;
    },
    async renderPages(_doc, context = {}) {
      if (typeof context.renderLegacy !== "function") {
        throw new Error(`renderLegacy est requis pour ${config.id}`);
      }
      return context.renderLegacy(config.id, config.reportOptions || {});
    }
  };
}

function createRendererModuleV1(renderer, overrides = {}) {
  return {
    ...renderer,
    ...overrides,
    enabled: overrides.enabled !== false,
    reportOptions: {
      ...(renderer.reportOptions || {}),
      ...(overrides.reportOptions || {})
    }
  };
}

const PDF_PAGE_REGISTRY = Object.freeze([
  createRendererModuleV1(CompanyPresentationPdfRenderer, { id: "company-presentation", label: "Présentation société", enabled: true, order: 10, reportOptions: { companyPresentation: true } }),
  createModuleV1({ id: "project-summary", label: "Synthèse du projet", enabled: true, order: 20, reportOptions: { projectSummary: true } }),
  createRendererModuleV1(LayoutPresentationPdfRenderer, { id: "layout-presentation", label: "Calepinage", enabled: true, order: 30, reportOptions: { layout: true } }),
  createRendererModuleV1(ProductionPdfRenderer, { id: "production", label: "Production", enabled: true, order: 40, reportOptions: { production: true } }),
  createModuleV1({ id: "equipment", label: "Matériels", enabled: true, order: 50, reportOptions: { equipment: true } }),
  createRendererModuleV1(FinancialPdfRenderer, { id: "finance", label: "Analyse financière", enabled: true, order: 60, reportOptions: { finance: true } }),
  createRendererModuleV1(QuotePdfRenderer, { id: "quote", label: "Devis complet", enabled: true, order: 70, reportOptions: { quotation: true } }),
  createModuleV1({ id: "resources", label: "Ressources utiles", enabled: true, order: 75, reportOptions: { annexes: true } }),
  createRendererModuleV1(AnnexesPdfRenderer, { id: "annexes", label: "Annexes techniques", enabled: true, order: 80, reportOptions: { annexes: true } })
]);

export function getPdfPageRegistryV1() {
  return PDF_PAGE_REGISTRY.map((page) => ({ ...page }));
}

export function getPdfPageRegistryMapV1() {
  return new Map(getPdfPageRegistryV1().map((page) => [page.id, page]));
}

export function normalizePdfPageRegistryV1(customPages = []) {
  const defaults = getPdfPageRegistryMapV1();
  const merged = [];

  (Array.isArray(customPages) ? customPages : []).forEach((customPage) => {
    const base = defaults.get(customPage.id);
    if (!base) {
      return;
    }
    defaults.delete(customPage.id);
    merged.push({
      ...base,
      ...customPage,
      enabled: customPage.enabled !== false
    });
  });

  defaults.forEach((page) => merged.push(page));
  merged.sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  return merged;
}

export function movePdfPageRegistryItemV1(registry = [], id, direction) {
  const list = normalizePdfPageRegistryV1(registry);
  const index = list.findIndex((item) => item.id === id);
  if (index < 0) {
    return list;
  }

  const targetIndex = direction === "up"
    ? Math.max(0, index - 1)
    : Math.min(list.length - 1, index + 1);

  if (targetIndex === index) {
    return list;
  }

  const swap = list[targetIndex];
  list[targetIndex] = list[index];
  list[index] = swap;

  return list.map((item, idx) => ({ ...item, order: (idx + 1) * 10 }));
}
