import { createSctdPdfApiClient } from "../pdf-html/SctdPdfApiClient.js";
import { getSctdPdfModuleRegistry } from "../pdf-html/SctdPdfModuleRegistry.js";
import { buildSctdPdfManifestFromRegistry } from "../pdf-html/SctdPdfManifest.js";
import { buildProjectViewModel } from "./PdfContext.js";
import { runPdfDiagnostics } from "./PdfDiagnostics.js";

function normalizeOutput(output) {
  if (output === "html") {
    return "html";
  }
  return "pdf";
}

export function createPdfRenderer(options = {}) {
  const apiClient = options.apiClient || createSctdPdfApiClient();

  function prepare({ projectContext = {}, documentType = "full-report", documentTitle = "Etude photovoltaique personnalisee", registry = null, debug = false } = {}) {
    const normalizedRegistry = Array.isArray(registry) && registry.length > 0 ? registry : getSctdPdfModuleRegistry();
    const manifest = buildSctdPdfManifestFromRegistry(normalizedRegistry, documentTitle);
    const viewModel = buildProjectViewModel(projectContext, { documentType, documentTitle });
    const diagnostics = runPdfDiagnostics(projectContext, viewModel);

    if (!diagnostics.ok) {
      const error = new Error(diagnostics.errors.map((item) => item.message).join("\n") || "Diagnostic PDF invalide");
      error.diagnostics = diagnostics;
      throw error;
    }

    return {
      manifest,
      viewModel,
      diagnostics,
      payload: {
        documentType,
        modules: manifest.modules,
        data: viewModel,
        manifest,
        debug
      }
    };
  }

  return {
    async getHealth() {
      return apiClient.getHealth();
    },
    prepare,
    async renderHtml(params = {}) {
      const prepared = prepare(params);
      const response = await apiClient.generate({
        ...prepared.payload,
        output: "html"
      });

      return {
        ...prepared,
        html: response.html || "",
        pdfBlob: null,
        filename: response.filename || "",
        serverDiagnostics: response.diagnostics || null
      };
    },
    async generatePdf(params = {}) {
      const prepared = prepare(params);
      const response = await apiClient.generate({
        ...prepared.payload,
        output: "pdf"
      });

      return {
        ...prepared,
        html: "",
        pdfBlob: response.blob || null,
        filename: response.filename || "",
        serverDiagnostics: response.diagnostics || null
      };
    },
    async render({ projectContext = {}, documentType = "full-report", documentTitle = "Etude photovoltaique personnalisee", registry = null, output = "pdf", debug = false } = {}) {
      if (normalizeOutput(output) === "html") {
        return this.renderHtml({ projectContext, documentType, documentTitle, registry, debug });
      }
      return this.generatePdf({ projectContext, documentType, documentTitle, registry, debug });
    }
  };
}