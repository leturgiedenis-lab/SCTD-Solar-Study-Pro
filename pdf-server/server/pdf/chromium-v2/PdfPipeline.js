import { PdfGenerationError } from "../chromium/PdfGenerationError.js";

function toErrorMessage(prefix, diagnostics) {
  const details = diagnostics?.errors?.map((item) => item.message).join(" | ");
  return details ? `${prefix}: ${details}` : prefix;
}

export class PdfPipeline {
  constructor(options = {}) {
    this.htmlRenderer = options.htmlRenderer;
    this.chromiumEngine = options.chromiumEngine;
    this.diagnostics = options.diagnostics;
    this.mergeService = options.mergeService;
  }

  async generate(payload = {}) {
    const rendered = this.htmlRenderer.render(payload);
    const preflight = this.diagnostics.analyze({
      payload,
      viewModel: rendered.resolvedViewModel,
      html: rendered.html
    });

    if (!preflight.ok) {
      await this.diagnostics.writeDebugBundle({
        payload,
        viewModel: rendered.resolvedViewModel,
        html: rendered.html,
        diagnostics: preflight,
        error: new Error(toErrorMessage("Diagnostic PDF invalide", preflight))
      });
      throw new PdfGenerationError(toErrorMessage("Diagnostic PDF invalide", preflight), preflight);
    }

    if (payload.output === "html") {
      return {
        html: rendered.html,
        diagnostics: preflight,
        viewModel: rendered.resolvedViewModel
      };
    }

    try {
      const chromiumResult = await this.chromiumEngine.generate({ html: rendered.html });
      const finalDiagnostics = this.diagnostics.analyze({
        payload,
        viewModel: rendered.resolvedViewModel,
        html: rendered.html,
        pageInfo: chromiumResult.pageInfo,
        pdfBuffer: chromiumResult.pdfBuffer
      });

      if (!finalDiagnostics.ok || payload.debug === true) {
        await this.diagnostics.writeDebugBundle({
          payload,
          viewModel: rendered.resolvedViewModel,
          html: rendered.html,
          screenshotBuffer: chromiumResult.screenshotBuffer,
          pdfBuffer: chromiumResult.pdfBuffer,
          diagnostics: finalDiagnostics
        });
      }

      if (!finalDiagnostics.ok) {
        throw new PdfGenerationError(toErrorMessage("Validation Chromium echouee", finalDiagnostics), finalDiagnostics);
      }

      return {
        html: rendered.html,
        pdfBuffer: chromiumResult.pdfBuffer,
        screenshotBuffer: chromiumResult.screenshotBuffer,
        diagnostics: finalDiagnostics,
        viewModel: rendered.resolvedViewModel
      };
    } catch (error) {
      await this.diagnostics.writeDebugBundle({
        payload,
        viewModel: rendered.resolvedViewModel,
        html: rendered.html,
        screenshotBuffer: error?.screenshotBuffer || null,
        pdfBuffer: error?.pdfBuffer || null,
        diagnostics: error?.details || null,
        error
      });

      if (error instanceof PdfGenerationError) {
        throw error;
      }
      throw new PdfGenerationError("Echec de generation Chromium V2", { cause: error?.message || String(error) });
    }
  }

  async renderHtml(payload = {}) {
    const result = await this.generate({ ...payload, output: "html" });
    return result.html;
  }

  async generatePdf(payload = {}) {
    const result = await this.generate({ ...payload, output: "pdf" });
    return result.pdfBuffer;
  }

  async generatePng(payload = {}) {
    const result = await this.generate({ ...payload, output: "png" });
    return result.screenshotBuffer;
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