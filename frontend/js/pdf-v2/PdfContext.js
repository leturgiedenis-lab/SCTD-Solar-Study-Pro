import { buildSctdPdfViewModel } from "../pdf-html/SctdPdfViewModel.js?cb=20260823-commercial-charts-v1";

function cloneJson(value, fallback) {
  if (value == null) {
    return fallback;
  }
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_error) {
    return fallback;
  }
}

function dedupeBy(items = [], keyFactory) {
  const seen = new Set();
  return items.filter((item, index) => {
    const key = String(keyFactory(item, index) || "").trim();
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function buildEquipmentFromQuote(quote = {}) {
  const items = Array.isArray(quote.items) ? quote.items : [];
  return dedupeBy(
    items.filter((item) => item?.notice !== true && Number(item?.quantity || 0) > 0),
    (item) => `${item.reference || ""}::${item.designation || ""}`
  ).map((item) => ({
    designation: item.designation || "Prestation",
    description: item.description || "",
    reference: item.reference || "",
    quantity: Number(item.quantity || 0),
    unitPriceHt: Number(item.unitPriceHt || 0),
    vatRate: Number(item.vatRate || 0)
  }));
}

function pushUniqueImage(target, type, title, url) {
  const normalizedUrl = String(url || "").trim();
  if (!normalizedUrl) {
    return;
  }
  if (target.some((item) => item.url === normalizedUrl)) {
    return;
  }
  target.push({ type, title, url: normalizedUrl });
}

function svgMarkupToDataUrl(svgMarkup = "") {
  const cleanMarkup = String(svgMarkup || "").trim();
  if (!cleanMarkup) {
    return "";
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanMarkup)}`;
}

export function createProjectContext(sourceContext = {}, options = {}) {
  const quote = cloneJson(sourceContext.quote, {});
  const branding = cloneJson(sourceContext.branding, {});
  const client = cloneJson(sourceContext.client, {});
  const production = cloneJson(sourceContext.production, {});
  const profitability = cloneJson(sourceContext.profitability ?? sourceContext.finance?.summary, {});
  const profitabilityYearly = cloneJson(sourceContext.profitabilityYearly ?? sourceContext.finance?.yearly, []);
  const layoutState = cloneJson(sourceContext.layoutState, {});
  const capture = cloneJson(sourceContext.capture, {});
  const productionRoofs = dedupeBy(cloneJson(sourceContext.productionRoofs ?? sourceContext.project?.productionRoofs, []), (roof, index) => roof?.name || `roof-${index}`);
  const materials = buildEquipmentFromQuote(quote);
  const annexes = [];

  return {
    allowIncoherentPdf: sourceContext?.allowIncoherentPdf === true,
    traceId: String(sourceContext?.traceId || sourceContext?.pdfTrace?.traceId || "").trim(),
    pdfTrace: cloneJson(sourceContext?.pdfTrace, null),
    projectContext: cloneJson(sourceContext?.projectContext, {}),
    applicationState: cloneJson(sourceContext.applicationState, {}),
    clientProfileState: cloneJson(sourceContext.clientProfileState ?? sourceContext.applicationState?.clientProfileState, {}),
    consumptionAnalysisResult: cloneJson(sourceContext.consumptionAnalysisResult ?? sourceContext.applicationState?.consumptionAnalysisResult, null),
    energyAnalysis: cloneJson(sourceContext.energyAnalysis ?? sourceContext.applicationState?.energyAnalysis, null),
    profitability,
    profitabilityYearly,
    roofMeta: cloneJson(sourceContext.roofMeta ?? sourceContext.project?.roofMeta, {}),
    heroImageUrl: sourceContext.heroImageUrl || "",
    branding: {
      ...branding,
      logoUrl: branding.logoUrl || ""
    },
    client,
    project: {
      reference: quote.reference || sourceContext?.applicationState?.projectReference || "SCTD",
      roofMeta: cloneJson(sourceContext.roofMeta, {}),
      inverter: cloneJson(sourceContext.inverter, null),
      quoteValidityDate: sourceContext.quoteValidityDate || ""
    },
    production,
    material: {
      equipment: materials
    },
    quote,
    productCatalog: cloneJson(sourceContext.productCatalog, []),
    resourceDocuments: cloneJson(sourceContext.resourceDocuments, []),
    finance: {
      summary: profitability,
      yearly: profitabilityYearly
    },
    schema: {
      inverter: cloneJson(sourceContext.inverter, null),
      imageUrl: svgMarkupToDataUrl(layoutState?.singleLineDiagramV1?.svgMarkup || "") || layoutState?.singleLineDiagramV1?.pngDataUrl
    },
    annexes,
    logo: branding.logoUrl || "",
    images: {
      layout: capture?.dataUrl || layoutState?.studyImage || "",
      list: annexes.map((item) => item.url)
    },
    layoutState,
    capture,
    productionRoofs,
    cgvText: sourceContext.cgvText || "",
    requestedModules: cloneJson(options.requestedModules || layoutState.reportOptions, {})
  };
}

export function buildProjectViewModel(projectContext = {}, options = {}) {
  const viewModel = buildSctdPdfViewModel(projectContext, options);
  const requestedModules = projectContext?.requestedModules && typeof projectContext.requestedModules === "object"
    ? projectContext.requestedModules
    : {};
  const clientConsumption = Number(
    projectContext?.client?.annualConsumptionKwh
    || projectContext?.applicationState?.financialData?.clientConsumption?.annualConsumptionKwh
    || projectContext?.finance?.summary?.annualConsumptionKwh
    || 0
  );
  const financeAllowedByConsumption = Number.isFinite(clientConsumption) && clientConsumption > 0;

  const mergedModules = {
    ...(viewModel.modules || {}),
    ...requestedModules
  };
  const electricalDiagramImageUrl = String(
    viewModel?.electricalDiagram?.imageUrl
    || svgMarkupToDataUrl(projectContext?.layoutState?.singleLineDiagramV1?.svgMarkup || "")
    || projectContext?.layoutState?.singleLineDiagramV1?.pngDataUrl
    || ""
  ).trim();
  const electricalDiagramEnabled = Boolean(electricalDiagramImageUrl);
  mergedModules.electricalDiagram = electricalDiagramEnabled;
  mergedModules.singleLineDiagram = electricalDiagramEnabled;
  mergedModules.single_line_diagram = electricalDiagramEnabled;
  mergedModules.schemaUnifilaire = electricalDiagramEnabled;
  mergedModules.schema_unifilaire = electricalDiagramEnabled;

  if (!financeAllowedByConsumption) {
    mergedModules.finance = false;
  }

  const hasPanelLayoutImage = Boolean(String(viewModel?.panelLayout?.image || viewModel?.project?.layoutImageUrl || "").trim());
  if (!hasPanelLayoutImage) {
    mergedModules.layout = false;
  }

  return {
    ...viewModel,
    electricalDiagram: {
      ...(viewModel.electricalDiagram || {}),
      enabled: electricalDiagramEnabled,
      imageUrl: electricalDiagramImageUrl
    },
    traceId: String(projectContext?.traceId || "").trim(),
    pdfTrace: cloneJson(projectContext?.pdfTrace, null),
    projectContext: cloneJson(projectContext?.projectContext, {}),
    modules: mergedModules
  };
}

export function listProjectAssets(projectContext = {}) {
  const assets = [];
  pushUniqueImage(assets, "logo", "Logo", projectContext?.branding?.logoUrl || projectContext?.logo || "");
  (Array.isArray(projectContext?.annexes) ? projectContext.annexes : []).forEach((annexe) => {
    pushUniqueImage(assets, annexe.type || "annexe", annexe.title || "Annexe", annexe.url || "");
  });
  return assets;
}