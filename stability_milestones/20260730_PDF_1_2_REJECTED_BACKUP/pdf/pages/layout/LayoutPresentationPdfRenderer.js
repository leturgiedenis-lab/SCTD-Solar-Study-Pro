import { LayoutPresentationPdfPage } from "./LayoutPresentationPdfPage.js";
import { getLayoutPresentationPageData } from "./LayoutPresentationPdfData.js";

export const LayoutPresentationPdfRenderer = {
  ...LayoutPresentationPdfPage,
  reportOptions: {
    projectSummary: true,
    layout: true
  },
  getPageData(reportData) {
    return getLayoutPresentationPageData(reportData);
  },
  validatePageData(data = {}) {
    return {
      valid: Boolean(data.client?.fullName) && Boolean(data.layout),
      warnings: data.layout?.studyImage ? [] : ["Capture calepinage absente"]
    };
  },
  estimatePageCount(data = {}) {
    const roofCount = Array.isArray(data.productionRoofs) ? data.productionRoofs.length : 0;
    return roofCount > 6 ? 2 : 1;
  },
  async renderPages(_doc, context = {}) {
    if (typeof context.renderLegacy !== "function") {
      throw new Error("renderLegacy est requis pour LayoutPresentationPdfRenderer");
    }
    return context.renderLegacy(this.id, this.reportOptions);
  }
};
