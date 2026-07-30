import { createPuppeteerPdfOptions } from "./PuppeteerPdfOptions.js";
import { PdfGenerationError } from "./PdfGenerationError.js";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export class ChromiumPdfService {
  constructor(options = {}) {
    this.nunjucksEnv = options.nunjucksEnv;
    this.browserManager = options.browserManager;
    this.assetResolver = options.assetResolver;
    this.temporaryFileService = options.temporaryFileService;
    this.mergeService = options.mergeService;
  }

  buildTemplateContext(payload = {}) {
    const data = clone(payload.data || {});
    const modules = clone(payload.modules || data.modules || {});
    return {
      ...data,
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

  renderHtml(payload = {}) {
    const context = this.buildTemplateContext(payload);
    return this.nunjucksEnv.render("core/document.html", context);
  }

  async generatePdf(payload = {}) {
    const html = this.renderHtml(payload);
    try {
      return await this.browserManager.withPage(async (page) => {
        await page.setContent(html, { waitUntil: "networkidle0" });
        await page.emulateMediaType("print");
        await page.evaluate(async () => {
          const images = Array.from(document.images || []);
          await Promise.all(images.map((image) => {
            if (image.complete) {
              return Promise.resolve();
            }
            return new Promise((resolve) => {
              image.addEventListener("load", resolve, { once: true });
              image.addEventListener("error", resolve, { once: true });
            });
          }));
        });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(() => document.documentElement.dataset.pdfReady === "true");
        const pdfBytes = await page.pdf(createPuppeteerPdfOptions());
        return Buffer.from(pdfBytes);
      });
    } catch (error) {
      throw new PdfGenerationError("Echec de generation Chromium", { cause: error?.message || String(error) });
    }
  }

  async generateModulePdf(payload = {}) {
    return this.generatePdf(payload);
  }

  async generateQuotePdf(payload = {}) {
    return this.generatePdf(payload);
  }

  async mergeAnnexes(basePdfBuffer, annexBuffers = []) {
    return this.mergeService.mergeBuffers([basePdfBuffer, ...annexBuffers]);
  }
}