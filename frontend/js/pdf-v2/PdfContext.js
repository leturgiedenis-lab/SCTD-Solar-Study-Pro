import { buildSctdPdfViewModel } from "../pdf-html/SctdPdfViewModel.js";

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

  pushUniqueImage(
    annexes,
    "schema",
    "Schéma unifilaire électrique professionnel",
    svgMarkupToDataUrl(layoutState?.singleLineDiagramV1?.svgMarkup || "") || layoutState?.singleLineDiagramV1?.pngDataUrl
  );

  return {
    allowIncoherentPdf: sourceContext?.allowIncoherentPdf === true,
    traceId: String(sourceContext?.traceId || sourceContext?.pdfTrace?.traceId || "").trim(),
    pdfTrace: cloneJson(sourceContext?.pdfTrace, null),
    projectContext: cloneJson(sourceContext?.projectContext, {}),
    applicationState: cloneJson(sourceContext.applicationState, {}),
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
  const electricalDiagramRequested = (
    requestedModules?.electricalDiagram === true
    || requestedModules?.singleLineDiagram === true
    || requestedModules?.single_line_diagram === true
    || requestedModules?.schemaUnifilaire === true
    || requestedModules?.schema_unifilaire === true
  );

  const hasRealSchemaAnnex = Array.isArray(viewModel?.annexes)
    && viewModel.annexes.some((item) => {
      const title = String(item?.title || "").toLowerCase();
      const imageUrl = String(item?.imageUrl || "").trim();
      return Boolean(imageUrl) && (title.includes("schéma unifilaire") || title.includes("schema unifilaire"));
    });

  if (!hasRealSchemaAnnex && !electricalDiagramRequested) {
    mergedModules.electricalDiagram = false;
    mergedModules.singleLineDiagram = false;
    mergedModules.single_line_diagram = false;
    mergedModules.schemaUnifilaire = false;
    mergedModules.schema_unifilaire = false;
  }

  if (!financeAllowedByConsumption) {
    mergedModules.finance = false;
  }

  const hasPanelLayoutImage = Boolean(String(viewModel?.panelLayout?.image || viewModel?.project?.layoutImageUrl || "").trim());
  if (!hasPanelLayoutImage) {
    mergedModules.layout = false;
  }

  return {
    ...viewModel,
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