export class HtmlRendererV2 {
  constructor(options = {}) {
    this.nunjucksEnv = options.nunjucksEnv;
    this.assetResolver = options.assetResolver;
  }

  normalizeModules(payloadModules, viewModelModules = {}) {
    const fallback = { ...(viewModelModules || {}) };

    if (Array.isArray(payloadModules)) {
      Object.keys(fallback).forEach((key) => {
        fallback[key] = false;
      });
      payloadModules.forEach((moduleId) => {
        if (typeof moduleId === "string" && moduleId) {
          fallback[moduleId] = true;
        }
      });
      return fallback;
    }

    if (payloadModules && typeof payloadModules === "object") {
      return {
        ...fallback,
        ...payloadModules
      };
    }

    return fallback;
  }

  parseLocalizedDecimal(value) {
    if (value === null || value === undefined) {
      return null;
    }
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }
    const raw = String(value || "").trim();
    if (!raw) {
      return null;
    }
    const normalized = raw
      .replace(/\s+/g, "")
      .replace(/€/g, "")
      .replace(/kwh\/an/gi, "")
      .replace(/kwh/gi, "")
      .replace(/,/g, ".");
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }

  formatCurrencyFr(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return "";
    }
    return new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(parsed);
  }

  ensureProjectSummaryEstimatedSavings(viewModel = {}) {
    if (!viewModel || typeof viewModel !== "object") {
      return viewModel;
    }
    const production = viewModel.production && typeof viewModel.production === "object"
      ? viewModel.production
      : {};

    const annualKwh = this.parseLocalizedDecimal(production.annualKwh);
    const assumptions = production.assumptions && typeof production.assumptions === "object"
      ? production.assumptions
      : {};
    const price = this.parseLocalizedDecimal(assumptions.electricityPriceEuroPerKwh)
      ?? this.parseLocalizedDecimal(assumptions.priceEuroPerKwh)
      ?? 0.24;

    if (Number.isFinite(annualKwh) && annualKwh > 0 && Number.isFinite(price) && price > 0) {
      production.summaryEstimatedAnnualSavings = this.formatCurrencyFr(annualKwh * price);
      viewModel.production = production;
    }

    return viewModel;
  }

  buildTemplateContext(payload = {}) {
    const resolvedViewModel = this.assetResolver.resolveViewModelAssets(payload.data || {});
    const viewModel = this.ensureProjectSummaryEstimatedSavings(resolvedViewModel);
    const modules = this.normalizeModules(payload.modules, viewModel.modules);

    return {
      ...viewModel,
      modules,
      debug: payload.debug === true,
      assetsBaseUrl: this.assetResolver.resolveTemplateAsset("core"),
      templateAssets: {
        tokensCss: this.assetResolver.resolveTemplateAsset("core/tokens.css"),
        componentsCss: this.assetResolver.resolveTemplateAsset("core/components.css"),
        tablesCss: this.assetResolver.resolveTemplateAsset("core/tables.css"),
        chartsCss: this.assetResolver.resolveTemplateAsset("core/charts.css"),
        quoteCss: this.assetResolver.resolveTemplateAsset("core/quote.css"),
        cgvCss: this.assetResolver.resolveTemplateAsset("core/cgv.css"),
        annexesCss: this.assetResolver.resolveTemplateAsset("core/annexes.css"),
        printCss: this.assetResolver.resolveTemplateAsset("core/print.css")
      }
    };
  }

  render(payload = {}) {
    const context = this.buildTemplateContext(payload);
    return {
      viewModel: JSON.parse(JSON.stringify(payload.data || {})),
      resolvedViewModel: context,
      html: this.nunjucksEnv.render("core/document.html", context)
    };
  }
}