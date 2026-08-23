import { createProjectContext } from "./PdfContext.js";
import { createPdfRenderer } from "./PdfRenderer.js";
import { createPdfPreviewManager } from "./PdfPreview.js";
import { finalizePdfDownload } from "./PdfDownload.js";
import { buildPdfFileName } from "./PdfAssets.js?cb=20260820-storage-quote-v1";

function normalizeMode(mode) {
  if (mode === "html" || mode === "preview") {
    return mode;
  }
  return "download";
}

export function createPdfEngineV2(options = {}) {
  const renderer = options.renderer || createPdfRenderer(options);
  const previewManager = options.previewManager || createPdfPreviewManager();

  return {
    async generate({ sourceContext = {}, requestedModules = null, documentType = "full-report", documentTitle = "Etude photovoltaique personnalisee", mode = "download", previewFrame = null, debug = false, registry = null } = {}) {
      const normalizedMode = normalizeMode(mode);
      const projectContext = createProjectContext(sourceContext, { requestedModules });
      const htmlResult = await renderer.renderHtml({
        projectContext,
        documentType,
        documentTitle,
        registry,
        debug
      });

      if (normalizedMode === "html") {
        const htmlOnlyResult = {
          ...htmlResult,
          mode: normalizedMode,
          filename: buildPdfFileName(htmlResult.viewModel),
          projectContext
        };

        if (previewFrame) {
          previewManager.showHtml(previewFrame, htmlOnlyResult.html);
        }
        return htmlOnlyResult;
      }

      const pdfResult = await renderer.generatePdf({
        projectContext,
        documentType,
        documentTitle,
        registry,
        debug
      });

      const result = {
        ...pdfResult,
        html: htmlResult.html || pdfResult.html || "",
        manifest: pdfResult.manifest || htmlResult.manifest,
        viewModel: pdfResult.viewModel || htmlResult.viewModel,
        diagnostics: pdfResult.diagnostics || htmlResult.diagnostics,
        mode: normalizedMode,
        filename: pdfResult.filename || buildPdfFileName(pdfResult.viewModel || htmlResult.viewModel),
        projectContext
      };

      if (normalizedMode === "preview") {
        if (result.pdfBlob && previewFrame) {
          previewManager.showPdf(previewFrame, result.pdfBlob);
        }
        return result;
      }
      return finalizePdfDownload(result);
    },
    clearPreview(previewFrame = null) {
      previewManager.clear(previewFrame);
    }
  };
}