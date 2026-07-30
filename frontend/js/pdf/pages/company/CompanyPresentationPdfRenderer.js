import { CompanyPresentationPdfPage } from "./CompanyPresentationPdfPage.js";
import { getCompanyPresentationPageData } from "./CompanyPresentationPdfData.js";

export const CompanyPresentationPdfRenderer = {
  ...CompanyPresentationPdfPage,
  reportOptions: {
    cover: true
  },
  getPageData(reportData) {
    return getCompanyPresentationPageData(reportData);
  },
  validatePageData(data = {}) {
    return {
      valid: Boolean(data.company?.name),
      warnings: data.company?.address ? [] : ["Adresse societe absente"]
    };
  },
  estimatePageCount() {
    return 1;
  },
  async renderPages(_doc, context = {}) {
    if (typeof context.renderLegacy !== "function") {
      throw new Error("renderLegacy est requis pour CompanyPresentationPdfRenderer");
    }
    return context.renderLegacy(this.id, this.reportOptions);
  }
};
