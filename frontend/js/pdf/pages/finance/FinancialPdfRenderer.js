import { FinancialPdfPage } from "./FinancialPdfPage.js";
import { getFinancialPdfPageData } from "./FinancialPdfData.js";

export const FinancialPdfRenderer = {
  ...FinancialPdfPage,
  reportOptions: {
    finance: true
  },
  getPageData(reportData) {
    return getFinancialPdfPageData(reportData);
  },
  validatePageData(data = {}) {
    return {
      valid: Number(data.finance?.installationCostTtc || 0) >= 0,
      warnings: Number(data.finance?.simplePaybackYears || 0) > 0 ? [] : ["Retour sur investissement non disponible"]
    };
  },
  estimatePageCount(data = {}) {
    const yearly = Array.isArray(data.finance?.yearly) ? data.finance.yearly.length : 0;
    return yearly > 12 ? 2 : 1;
  },
  async renderPages(_doc, context = {}) {
    if (typeof context.renderLegacy !== "function") {
      throw new Error("renderLegacy est requis pour FinancialPdfRenderer");
    }
    return context.renderLegacy(this.id, this.reportOptions);
  }
};
