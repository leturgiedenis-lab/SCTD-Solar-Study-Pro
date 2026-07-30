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

  buildTemplateContext(payload = {}) {
    const viewModel = this.assetResolver.resolveViewModelAssets(payload.data || {});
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