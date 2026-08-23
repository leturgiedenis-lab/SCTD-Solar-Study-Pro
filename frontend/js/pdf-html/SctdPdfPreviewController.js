import { createSctdPdfApiClient, getPreferredPdfEngine } from "./SctdPdfApiClient.js?v=20260730-api4174";
import { buildSctdPdfManifestFromRegistry } from "./SctdPdfManifest.js?cb=20260814-pdf-schema-module-v1";
import { normalizeSctdPdfModuleRegistry } from "./SctdPdfModuleRegistry.js?cb=20260814-pdf-schema-module-v1";

function buildBridgeRequest(action, payload = {}) {
  return {
    type: "SCTD_PDF_BRIDGE_REQUEST",
    requestId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    action,
    ...payload
  };
}

async function requestProvider(providerFrame, action, payload = {}) {
  const request = buildBridgeRequest(action, payload);
  return await new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new Error("Bridge timeout"));
    }, 30000);

    function onMessage(event) {
      const message = event?.data;
      if (!message || message.type !== "SCTD_PDF_BRIDGE_RESPONSE" || message.requestId !== request.requestId) {
        return;
      }
      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      if (message.ok) {
        resolve(message.payload || {});
        return;
      }
      reject(new Error(message.error || "Bridge error"));
    }

    window.addEventListener("message", onMessage);
    providerFrame.contentWindow?.postMessage(request, window.location.origin);
  });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function createSctdPdfPreviewController(options = {}) {
  const apiClient = options.apiClient || createSctdPdfApiClient();

  return {
    async loadRegistry(providerFrame) {
      const payload = await requestProvider(providerFrame, "GET_HTML_PDF_REGISTRY");
      return normalizeSctdPdfModuleRegistry(payload.registry || []);
    },
    async loadViewModel(providerFrame, fixture = "") {
      return requestProvider(providerFrame, fixture ? "GET_HTML_PDF_FIXTURE" : "GET_HTML_PDF_VIEW_MODEL", fixture ? { fixture } : {});
    },
    async renderPreview({ providerFrame, registry, fixture = "", documentTitle = "Étude photovoltaïque personnalisée" }) {
      const viewModel = await this.loadViewModel(providerFrame, fixture);
      const manifest = buildSctdPdfManifestFromRegistry(registry, documentTitle);
      const response = await apiClient.generate({
        output: "html",
        documentType: fixture ? `fixture-${fixture}` : "full-report",
        modules: manifest.modules,
        data: viewModel.data,
        manifest
      });
      return { html: response.html, viewModel: viewModel.data, manifest };
    },
    async downloadPdf({ providerFrame, registry, fixture = "", documentTitle = "Étude photovoltaïque personnalisée", moduleId = "" }) {
      const viewModel = await this.loadViewModel(providerFrame, fixture);
      const manifest = buildSctdPdfManifestFromRegistry(registry, documentTitle);
      const blob = moduleId
        ? await apiClient.generateModulePdf({ output: "pdf", documentType: "module", moduleId, modules: [moduleId], data: viewModel.data, manifest })
        : await apiClient.generatePdf({ output: "pdf", documentType: fixture ? `fixture-${fixture}` : "full-report", modules: manifest.modules, data: viewModel.data, manifest });
      const fileLabel = moduleId ? `${moduleId}.pdf` : `${manifest.documentTitle}.pdf`;
      downloadBlob(blob, fileLabel);
      return { engine: getPreferredPdfEngine(), filename: fileLabel };
    }
  };
}