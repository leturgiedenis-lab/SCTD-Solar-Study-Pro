import { AnnexesPdfPage } from "./AnnexesPdfPage.js";
import { getAnnexesPdfPageData } from "./AnnexesPdfData.js";

export const AnnexesPdfRenderer = {
  ...AnnexesPdfPage,
  reportOptions: {
    annexes: true
  },
  getPageData(reportData, options = {}) {
    return getAnnexesPdfPageData(reportData, options);
  },
  validatePageData(data = {}) {
    const enabledAnnexes = Array.isArray(data.registry)
      ? data.registry.filter((item) => item.enabled)
      : [];
    return {
      valid: true,
      warnings: enabledAnnexes.length > 0 ? [] : ["Aucune annexe active"]
    };
  },
  estimatePageCount(data = {}) {
    const enabledAnnexes = Array.isArray(data.registry)
      ? data.registry.filter((item) => item.enabled)
      : [];
    return enabledAnnexes.length > 0 ? enabledAnnexes.length : 1;
  },
  async renderPages(_doc, context = {}) {
    if (typeof context.renderLegacy !== "function") {
      throw new Error("renderLegacy est requis pour AnnexesPdfRenderer");
    }
    return context.renderLegacy(this.id, this.reportOptions);
  }
};
