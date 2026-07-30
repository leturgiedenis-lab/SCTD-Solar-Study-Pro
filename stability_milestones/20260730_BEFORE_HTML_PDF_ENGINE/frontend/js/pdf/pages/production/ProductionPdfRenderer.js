import { ProductionPdfPage } from "./ProductionPdfPage.js";
import { getProductionPdfPageData } from "./ProductionPdfData.js";
import { ProductionChartRenderer } from "./ProductionChartRenderer.js";

export const ProductionPdfRenderer = {
  ...ProductionPdfPage,
  reportOptions: {
    production: true,
    electricalDiagram: true
  },
  getPageData(reportData) {
    return getProductionPdfPageData(reportData);
  },
  validatePageData(data = {}) {
    return {
      valid: Number(data.production?.annualProductionKwh || 0) >= 0,
      warnings: Number(data.production?.installedPowerKwp || 0) > 0 ? [] : ["Puissance installee absente"]
    };
  },
  estimatePageCount(data = {}) {
    const hasMonthly = Array.isArray(data.production?.monthlyProductionKwh) && data.production.monthlyProductionKwh.length > 0;
    return hasMonthly ? 2 : 1;
  },
  async renderPages(_doc, context = {}) {
    if (typeof context.renderLegacy !== "function") {
      throw new Error("renderLegacy est requis pour ProductionPdfRenderer");
    }
    ProductionChartRenderer.ensureLegend({});
    return context.renderLegacy(this.id, this.reportOptions);
  }
};
