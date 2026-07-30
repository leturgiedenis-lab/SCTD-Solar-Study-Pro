import { CompanyPresentationPdfRenderer } from "../pages/company/CompanyPresentationPdfRenderer.js";
import { LayoutPresentationPdfRenderer } from "../pages/layout/LayoutPresentationPdfRenderer.js";
import { ProductionPdfRenderer } from "../pages/production/ProductionPdfRenderer.js";
import { QuotePdfRenderer } from "../pages/quote/QuotePdfRenderer.js";
import { QuoteOptionsPdfRenderer } from "../pages/options/QuoteOptionsPdfRenderer.js";
import { FinancialPdfRenderer } from "../pages/finance/FinancialPdfRenderer.js";
import { AnnexesPdfRenderer } from "../pages/annexes/AnnexesPdfRenderer.js";

const PDF_PAGE_REGISTRY = Object.freeze([
  CompanyPresentationPdfRenderer,
  LayoutPresentationPdfRenderer,
  ProductionPdfRenderer,
  QuotePdfRenderer,
  QuoteOptionsPdfRenderer,
  FinancialPdfRenderer,
  AnnexesPdfRenderer
].map((renderer) => ({ ...renderer })));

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
