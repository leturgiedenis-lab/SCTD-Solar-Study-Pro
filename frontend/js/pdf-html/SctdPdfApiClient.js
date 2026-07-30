const DEFAULT_BASE_URL = window.SCTD_PDF_SERVER_URL || "http://127.0.0.1:4174";

async function parseResponse(response) {
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `HTTP ${response.status}`);
  }
  return response;
}

export function getPreferredPdfEngine() {
  return window.localStorage.getItem("SCTD_PDF_ENGINE") || "chromium";
}

export function setPreferredPdfEngine(engine) {
  window.localStorage.setItem("SCTD_PDF_ENGINE", engine === "jspdf" ? "jspdf" : "chromium");
}

export function createSctdPdfApiClient(baseUrl = DEFAULT_BASE_URL) {
  const rootUrl = String(baseUrl || DEFAULT_BASE_URL).replace(/\/$/, "");

  return {
    async getHealth() {
      const response = await fetch(`${rootUrl}/api/pdf/health`);
      return parseResponse(response).then((result) => result.json());
    },
    async renderHtml(payload) {
      const response = await fetch(`${rootUrl}/api/pdf/render-html`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      return parseResponse(response).then((result) => result.text());
    },
    async generatePdf(payload) {
      const response = await fetch(`${rootUrl}/api/pdf/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await parseResponse(response);
      return result.blob();
    },
    async generateModulePdf(payload) {
      const response = await fetch(`${rootUrl}/api/pdf/generate-module`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await parseResponse(response);
      return result.blob();
    },
    async generateQuotePdf(payload) {
      const response = await fetch(`${rootUrl}/api/pdf/generate-quote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await parseResponse(response);
      return result.blob();
    },
    async mergeAnnexes(payload) {
      const response = await fetch(`${rootUrl}/api/pdf/merge-annexes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await parseResponse(response);
      return result.blob();
    }
  };
}

export function buildPdfBlobUrl(blob) {
  return URL.createObjectURL(blob);
}

export function revokePdfBlobUrl(url) {
  if (url) {
    URL.revokeObjectURL(url);
  }
}