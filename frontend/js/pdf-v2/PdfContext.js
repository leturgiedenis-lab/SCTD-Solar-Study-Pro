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

export function createProjectContext(sourceContext = {}, options = {}) {
  const quote = cloneJson(sourceContext.quote, {});
  const branding = cloneJson(sourceContext.branding, {});
  const client = cloneJson(sourceContext.client, {});
  const production = cloneJson(sourceContext.production, {});
  const profitability = cloneJson(sourceContext.profitability, {});
  const profitabilityYearly = cloneJson(sourceContext.profitabilityYearly, []);
  const layoutState = cloneJson(sourceContext.layoutState, {});
  const capture = cloneJson(sourceContext.capture, {});
  const productionRoofs = dedupeBy(cloneJson(sourceContext.productionRoofs, []), (roof, index) => roof?.name || `roof-${index}`);
  const materials = buildEquipmentFromQuote(quote);
  const annexes = [];

  pushUniqueImage(annexes, "layout", "Calepinage", capture?.dataUrl || layoutState?.studyImage || "");
  pushUniqueImage(annexes, "schema", "Schema unifilaire", layoutState?.singleLineDiagramV1?.pngDataUrl || "");

  return {
    applicationState: cloneJson(sourceContext.applicationState, {}),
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
    finance: {
      summary: profitability,
      yearly: profitabilityYearly
    },
    schema: {
      inverter: cloneJson(sourceContext.inverter, null),
      imageUrl: layoutState?.singleLineDiagramV1?.pngDataUrl || ""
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

  return {
    ...viewModel,
    modules: {
      ...(viewModel.modules || {}),
      ...requestedModules
    }
  };
}

export function listProjectAssets(projectContext = {}) {
  const assets = [];
  pushUniqueImage(assets, "logo", "Logo", projectContext?.branding?.logoUrl || projectContext?.logo || "");
  pushUniqueImage(assets, "layout", "Calepinage", projectContext?.images?.layout || "");
  (Array.isArray(projectContext?.annexes) ? projectContext.annexes : []).forEach((annexe) => {
    pushUniqueImage(assets, annexe.type || "annexe", annexe.title || "Annexe", annexe.url || "");
  });
  return assets;
}