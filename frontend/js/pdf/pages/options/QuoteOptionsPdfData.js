const OPTIONS_INFO_NOTE = "Les options presentees sur cette page sont informatives et ne sont pas incluses dans le montant du devis, sauf validation expresse.";

export function getQuoteOptionsPdfPageData(reportData = {}) {
  return {
    equipment: reportData.equipment || {},
    infoNote: OPTIONS_INFO_NOTE
  };
}
