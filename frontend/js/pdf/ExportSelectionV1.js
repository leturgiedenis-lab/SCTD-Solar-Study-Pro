const CANONICAL_KEYS = Object.freeze([
  "cover",
  "summary",
  "panel_layout",
  "production",
  "consumption",
  "electricalDiagram",
  "financial_analysis",
  "quote",
  "storage_quote",
  "terms",
  "withdrawal"
]);

const ALIASES = Object.freeze({
  cover: ["cover"],
  summary: ["summary", "projectSummary", "company", "companyPresentation", "recap", "options"],
  panel_layout: ["panel_layout", "layout", "layoutPlan", "layoutImage", "panelLayout", "calepinage", "implantation", "roofLayout", "layoutCapture"],
  production: ["production"],
  consumption: ["consumption", "consumptionAnalysis", "consumption_analysis", "selfConsumption", "autoconsommation"],
  electricalDiagram: ["electricalDiagram", "singleLineDiagram", "single_line_diagram", "schemaUnifilaire", "schema_unifilaire"],
  financial_analysis: ["financial_analysis", "financialAnalysis", "finance", "profitability", "profitabilityAnalysis", "financial", "analyseFinanciere", "rentability"],
  quote: ["quote", "quotation"],
  storage_quote: ["storage_quote", "storageQuote", "batteryQuote", "quoteBattery"],
  terms: ["terms", "cgv"],
  withdrawal: ["withdrawal"]
});

const CANONICAL_TO_MODULE_ID = Object.freeze({
  cover: "cover",
  summary: "summary",
  panel_layout: "layout",
  production: "production",
  consumption: "consumption",
  electricalDiagram: "electricalDiagram",
  financial_analysis: "finance",
  quote: "quote",
  storage_quote: "storageQuote",
  terms: "quote",
  withdrawal: "quote"
});

const MODULE_ID_TO_CANONICAL = Object.freeze({
  cover: "cover",
  company: "summary",
  summary: "summary",
  layout: "panel_layout",
  production: "production",
  consumption: "consumption",
  electricalDiagram: "electricalDiagram",
  finance: "financial_analysis",
  quote: "quote",
  storageQuote: "storage_quote",
  equipment: "quote",
  annexes: "quote"
});

const DEFAULT_SELECTION = Object.freeze({
  cover: true,
  summary: true,
  panel_layout: true,
  production: true,
  consumption: true,
  electricalDiagram: false,
  financial_analysis: true,
  quote: true,
  storage_quote: false,
  terms: true,
  withdrawal: true
});

function toBool(value) {
  return value === true;
}

function normalizeKey(rawKey = "") {
  const key = String(rawKey || "").trim();
  if (!key) {
    return "";
  }
  for (const canonical of CANONICAL_KEYS) {
    if (ALIASES[canonical].includes(key)) {
      return canonical;
    }
  }
  return "";
}

export function normalizeExportSelection(selection = {}) {
  const normalized = { ...DEFAULT_SELECTION };
  const source = selection && typeof selection === "object" ? selection : {};

  Object.entries(source).forEach(([key, value]) => {
    const canonical = normalizeKey(key);
    if (!canonical) {
      return;
    }
    normalized[canonical] = toBool(value);
  });

  return normalized;
}

export function isPageSelected(selection = {}, key = "") {
  const normalized = normalizeExportSelection(selection);
  const canonical = normalizeKey(key);
  return canonical ? normalized[canonical] === true : false;
}

export function setPageSelected(selection = {}, key = "", enabled = false) {
  const normalized = normalizeExportSelection(selection);
  const canonical = normalizeKey(key);
  if (!canonical) {
    return normalized;
  }
  normalized[canonical] = enabled === true;
  return normalized;
}

export function reportOptionsToExportSelection(reportOptions = {}) {
  const options = reportOptions && typeof reportOptions === "object" ? reportOptions : {};
  const selection = { ...DEFAULT_SELECTION };

  CANONICAL_KEYS.forEach((canonical) => {
    const aliases = ALIASES[canonical] || [];
    const hasTrue = aliases.some((alias) => options[alias] === true);
    const hasExplicitAlias = aliases.some((alias) => Object.prototype.hasOwnProperty.call(options, alias));
    selection[canonical] = hasExplicitAlias ? hasTrue : DEFAULT_SELECTION[canonical] === true;
  });

  return normalizeExportSelection(selection);
}

export function exportSelectionToReportOptions(selection = {}, baseOptions = {}) {
  const normalized = normalizeExportSelection(selection);
  const next = {
    ...(baseOptions && typeof baseOptions === "object" ? baseOptions : {})
  };

  next.cover = normalized.cover;
  next.projectSummary = normalized.summary;
  next.layout = normalized.panel_layout;
  next.production = normalized.production;
  next.consumption = normalized.consumption;
  next.electricalDiagram = normalized.electricalDiagram;
  next.singleLineDiagram = normalized.electricalDiagram;
  next.single_line_diagram = normalized.electricalDiagram;
  next.schemaUnifilaire = normalized.electricalDiagram;
  next.schema_unifilaire = normalized.electricalDiagram;
  next.finance = normalized.financial_analysis;
  next.quotation = normalized.quote;
  next.storageQuote = normalized.storage_quote;
  next.cgv = normalized.terms;
  next.terms = normalized.terms;

  return next;
}

export function persistExportSelection(projectId, selection = {}) {
  const normalized = normalizeExportSelection(selection);
  const key = `sctd-pdf-export-selection-v1:${String(projectId || "default")}`;
  try {
    window.localStorage.setItem(key, JSON.stringify(normalized));
  } catch (_error) {
    // Best effort persistence.
  }
  return normalized;
}

export function loadExportSelection(projectId) {
  const key = `sctd-pdf-export-selection-v1:${String(projectId || "default")}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return normalizeExportSelection();
    }
    return normalizeExportSelection(JSON.parse(raw));
  } catch (_error) {
    return normalizeExportSelection();
  }
}

export function getPanelLayoutAvailability(projectContext = {}) {
  const capture = projectContext?.capture || {};
  const layoutState = projectContext?.layoutState || {};
  const projectId = String(projectContext?.project?.id || projectContext?.applicationState?.project?.id || "");
  const dataUrl = String(capture?.dataUrl || layoutState?.studyImage || "").trim();
  const width = Number(capture?.width || layoutState?.studyImageMeta?.width || 0);
  const height = Number(capture?.height || layoutState?.studyImageMeta?.height || 0);
  const panelCount = Number(capture?.panelCount || layoutState?.studyImageMeta?.panelCount || projectContext?.production?.panelCount || 0);
  const roofCount = Number(capture?.roofCount || layoutState?.studyImageMeta?.roofCount || projectContext?.production?.roofCount || 0);
  const mimeType = String(capture?.mimeType || "image/png");
  const stale = capture?.stale === true || layoutState?.studyImageStale === true;
  const sizeBytes = dataUrl.startsWith("data:")
    ? Math.max(0, Math.floor((dataUrl.length * 3) / 4))
    : dataUrl.length;

  let reasonCode = null;
  if (!dataUrl) {
    reasonCode = "PANEL_LAYOUT_CAPTURE_MISSING";
  } else if (!mimeType.startsWith("image/")) {
    reasonCode = "PANEL_LAYOUT_CAPTURE_EMPTY";
  } else if (!(width > 0 && height > 0)) {
    reasonCode = "PANEL_LAYOUT_CAPTURE_EMPTY";
  } else if (!(sizeBytes > 0)) {
    reasonCode = "PANEL_LAYOUT_CAPTURE_EMPTY";
  } else if (!(panelCount > 0 && roofCount > 0)) {
    reasonCode = "PANEL_LAYOUT_NOT_VALIDATED";
  } else if (stale) {
    reasonCode = "PANEL_LAYOUT_CAPTURE_MISSING";
  }

  return {
    available: reasonCode === null,
    validated: panelCount > 0 && roofCount > 0,
    projectId,
    layoutVersion: String(layoutState?.captureVersion || capture?.captureVersion || ""),
    capture: {
      type: dataUrl.startsWith("data:") ? "dataUrl" : (dataUrl ? "file" : ""),
      value: dataUrl,
      mimeType,
      width,
      height,
      sizeBytes
    },
    reasonCode
  };
}

export function isFinancialAnalysisAvailable(projectContext = {}) {
  const annualConsumptionKwh = Number(projectContext?.client?.annualConsumptionKwh || 0);
  const annualProductionKwh = Number(projectContext?.production?.annualProductionKwh || 0);
  const investmentTtc = Number(
    projectContext?.profitability?.installationCostTtc
      || projectContext?.applicationState?.financialData?.investment?.installationCostTtc
      || projectContext?.quote?.totals?.totalTtc
      || 0
  );
  const electricityPrice = Number(projectContext?.applicationState?.financialData?.clientConsumption?.electricityPriceEuroPerKwh || 0);

  let reasonCode = null;
  if (!(annualConsumptionKwh > 0)) {
    reasonCode = "FINANCIAL_ANALYSIS_CONSUMPTION_REQUIRED";
  } else if (!(annualProductionKwh > 0)) {
    reasonCode = "FINANCIAL_ANALYSIS_PRODUCTION_REQUIRED";
  } else if (!(investmentTtc > 0)) {
    reasonCode = "FINANCIAL_ANALYSIS_INVESTMENT_REQUIRED";
  } else if (!(electricityPrice > 0)) {
    reasonCode = "FINANCIAL_ANALYSIS_TARIFF_REQUIRED";
  }

  return {
    available: reasonCode === null,
    annualConsumptionKwh,
    reasonCode
  };
}

export function buildFinalExportPages(selection = {}, availability = {}) {
  const normalized = normalizeExportSelection(selection);
  const selectedPages = CANONICAL_KEYS.filter((key) => normalized[key] === true);

  const defaultAvailability = {
    cover: { available: true, reasonCode: null },
    summary: { available: true, reasonCode: null },
    panel_layout: availability?.panel_layout || { available: true, reasonCode: null },
    production: { available: true, reasonCode: null },
    consumption: availability?.consumption || { available: true, reasonCode: null },
    electricalDiagram: { available: true, reasonCode: null },
    financial_analysis: availability?.financial_analysis || { available: true, reasonCode: null },
    quote: { available: true, reasonCode: null },
    storage_quote: { available: true, reasonCode: null },
    terms: { available: true, reasonCode: null },
    withdrawal: { available: true, reasonCode: null }
  };

  const availablePages = CANONICAL_KEYS.filter((key) => defaultAvailability[key]?.available === true);
  const excludedPages = selectedPages
    .filter((key) => defaultAvailability[key]?.available !== true)
    .map((key) => ({
      key,
      reasonCode: defaultAvailability[key]?.reasonCode || "PAGE_UNAVAILABLE"
    }));

  const finalExportPages = selectedPages.filter((key) => defaultAvailability[key]?.available === true);

  return {
    selectedPages,
    availablePages,
    excludedPages,
    finalExportPages
  };
}

export function canonicalPageToModuleId(key = "") {
  return CANONICAL_TO_MODULE_ID[String(key || "")] || "";
}

export function moduleIdToCanonicalPage(moduleId = "") {
  return MODULE_ID_TO_CANONICAL[String(moduleId || "")] || "";
}
