import { QuotePdfPage } from "./QuotePdfPage.js";
import { getQuotePdfPageData } from "./QuotePdfData.js";
import { QuotePdfTableRenderer } from "./QuotePdfTableRenderer.js";

export const QuotePdfRenderer = {
  ...QuotePdfPage,
  reportOptions: {
    quotation: true,
    warranties: true,
    terms: true
  },
  getPageData(reportData) {
    return getQuotePdfPageData(reportData);
  },
  validatePageData(data = {}) {
    return {
      valid: QuotePdfTableRenderer.hasValidRows(data.quotation),
      warnings: Boolean(data.quotation?.reference) ? [] : ["Reference devis absente"]
    };
  },
  estimatePageCount(data = {}) {
    const lines = Array.isArray(data.quotation?.items) ? data.quotation.items.length : 0;
    return lines > 20 ? 2 : 1;
  },
  async renderPages(_doc, context = {}) {
    if (typeof context.renderLegacy !== "function") {
      throw new Error("renderLegacy est requis pour QuotePdfRenderer");
    }
    return context.renderLegacy(this.id, this.reportOptions);
  }
};
