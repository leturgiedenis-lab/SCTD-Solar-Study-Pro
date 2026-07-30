export function getLayoutPresentationPageData(reportData = {}) {
  return {
    client: reportData.client || {},
    project: reportData.project || {},
    layout: reportData.layout || {},
    productionRoofs: Array.isArray(reportData.layout?.roofTable) ? reportData.layout.roofTable : []
  };
}
