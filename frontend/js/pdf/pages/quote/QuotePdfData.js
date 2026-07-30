export function getQuotePdfPageData(reportData = {}) {
  return {
    branding: reportData.branding || {},
    client: reportData.client || {},
    project: reportData.project || {},
    quotation: reportData.quotation || {},
    warranties: reportData.warranties || {},
    terms: reportData.terms || {}
  };
}
