export function getProductionPdfPageData(reportData = {}) {
  return {
    project: reportData.project || {},
    production: reportData.production || {},
    finance: reportData.finance || {},
    assumptions: reportData.production?.assumptions || {}
  };
}
