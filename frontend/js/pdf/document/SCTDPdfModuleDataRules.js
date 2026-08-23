function hasPositiveNumber(value) {
  return Number.isFinite(Number(value)) && Number(value) > 0;
}

function hasNonEmptyText(value) {
  return String(value ?? "").trim().length > 0;
}

function hasAnyRows(value) {
  return Array.isArray(value) && value.length > 0;
}

function hasUsefulMonthlySeries(values) {
  return Array.isArray(values) && values.some((item) => hasPositiveNumber(item));
}

function hasEquipmentItems(reportData = {}) {
  const equipment = reportData.equipment || {};
  return Object.values(equipment).some((items) => Array.isArray(items) && items.some((item) => Number(item?.quantity || 0) > 0));
}

function hasRealAnnexes(reportData = {}) {
  return Array.isArray(reportData.terms?.annexes) && reportData.terms.annexes.length > 0;
}

function hasResourceDocuments(reportData = {}) {
  return Array.isArray(reportData.terms?.resourceDocuments) && reportData.terms.resourceDocuments.length > 0;
}

export function hasRenderableContent(moduleId, reportData = {}) {
  const state = getModuleState(moduleId, reportData);
  return state !== "absent";
}

function getModuleState(moduleId, reportData = {}) {
  const layout = reportData.layout || {};
  const production = reportData.production || {};
  const quotation = reportData.quotation || {};
  const finance = reportData.finance || {};
  const terms = reportData.terms || {};
  const client = reportData.client || {};

  const states = {
    "company-presentation": "complete",
    "project-summary": hasNonEmptyText(client.fullName) || hasPositiveNumber(production.annualProductionKwh) || hasPositiveNumber(quotation.totals?.totalTtc) ? "partial" : "absent",
    "layout-presentation": hasNonEmptyText(layout.studyImage) || hasPositiveNumber(layout.roofCount) || hasPositiveNumber(layout.panelCount) ? "partial" : "absent",
    production: hasPositiveNumber(production.annualProductionKwh) || hasUsefulMonthlySeries(production.monthlyProductionKwh) ? "partial" : "absent",
    "electrical-diagram": hasNonEmptyText(reportData.electricalDiagram?.pngDataUrl) || hasNonEmptyText(reportData.electricalDiagram?.svgMarkup) ? "partial" : "absent",
    equipment: hasEquipmentItems(reportData) ? "partial" : "absent",
    finance: hasPositiveNumber(finance.installationCostTtc) || hasPositiveNumber(finance.annualSavingEuro) || hasAnyRows(finance.yearly) ? "partial" : "absent",
    quote: hasAnyRows(quotation.items) ? "partial" : "absent",
    resources: hasResourceDocuments(reportData) ? "partial" : "absent",
    annexes: hasRealAnnexes(reportData) || hasNonEmptyText(reportData.electricalDiagram?.pngDataUrl) ? "partial" : "absent"
  };

  return states[moduleId] || "absent";
}

export function validatePdfModuleData(moduleId, reportData = {}) {
  const state = getModuleState(moduleId, reportData);
  const warnings = [];

  if (state === "partial") {
    warnings.push("Certaines informations sont manquantes pour ce module.");
  }
  if (state === "absent") {
    warnings.push("Aucune donnée exploitable pour ce module.");
  }

  return {
    moduleId,
    state,
    valid: state !== "absent",
    warnings
  };
}

export function shouldRenderPdfModule(moduleId, reportData = {}, options = {}) {
  const forceRender = options.forceRender === true;
  const status = validatePdfModuleData(moduleId, reportData);
  if (forceRender) {
    return true;
  }
  return status.state !== "absent";
}
