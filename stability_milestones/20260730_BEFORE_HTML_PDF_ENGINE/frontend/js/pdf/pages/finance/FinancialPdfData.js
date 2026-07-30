const DISCLAIMER = "Les resultats presentes sont des estimations basees sur les hypotheses saisies dans l'etude et ne constituent pas une garantie de resultat.";

export function getFinancialPdfPageData(reportData = {}) {
  return {
    finance: reportData.finance || {},
    production: reportData.production || {},
    quotation: reportData.quotation || {},
    disclaimer: DISCLAIMER
  };
}
