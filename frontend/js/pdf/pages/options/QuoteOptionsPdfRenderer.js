import { QuoteOptionsPdfPage } from "./QuoteOptionsPdfPage.js";
import { getQuoteOptionsPdfPageData } from "./QuoteOptionsPdfData.js";

function hasAnyOptionGroup(equipment = {}) {
  return Object.values(equipment).some((group) => Array.isArray(group) && group.length > 0);
}

export const QuoteOptionsPdfRenderer = {
  ...QuoteOptionsPdfPage,
  reportOptions: {
    equipment: true
  },
  getPageData(reportData) {
    return getQuoteOptionsPdfPageData(reportData);
  },
  validatePageData(data = {}) {
    return {
      valid: true,
      warnings: hasAnyOptionGroup(data.equipment) ? [] : ["Aucune option commerciale selectionnee"]
    };
  },
  estimatePageCount(data = {}) {
    return hasAnyOptionGroup(data.equipment) ? 1 : 0;
  },
  async renderPages(_doc, context = {}) {
    if (typeof context.renderLegacy !== "function") {
      throw new Error("renderLegacy est requis pour QuoteOptionsPdfRenderer");
    }
    return context.renderLegacy(this.id, this.reportOptions);
  }
};
