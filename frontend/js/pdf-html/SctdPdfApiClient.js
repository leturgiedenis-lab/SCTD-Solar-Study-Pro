const DEFAULT_BASE_URL = window.SCTD_PDF_SERVER_URL || "http://127.0.0.1:4174";
const DEFAULT_DIAGNOSTICS_PATH = "pdf-server/debug/";

function extractFilenameFromDisposition(value = "") {
  const match = /filename="?([^";]+)"?/i.exec(String(value || ""));
  return match ? decodeURIComponent(match[1]) : "";
}

async function parseResponse(response) {
  if (!response.ok) {
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    const rawBody = await response.text();
    let payload = null;

    if (contentType.includes("application/json")) {
      try {
        payload = JSON.parse(rawBody);
      } catch (_error) {
        payload = null;
      }
    }

    const message = payload?.error || rawBody || `HTTP ${response.status}`;
    const error = new Error(message);
    error.details = payload?.details || null;
    error.diagnosticsPath = payload?.diagnosticsPath || DEFAULT_DIAGNOSTICS_PATH;
    throw error;
  }
  return response;
}

export function getPreferredPdfEngine() {
  return "chromium-v2";
}

export function setPreferredPdfEngine(_engine) {
  window.localStorage.setItem("SCTD_PDF_ENGINE", "chromium-v2");
}

export function createSctdPdfApiClient(baseUrl = DEFAULT_BASE_URL) {
  const rootUrl = String(baseUrl || DEFAULT_BASE_URL).replace(/\/$/, "");

  return {
    async generate(payload) {
      const response = await fetch(`${rootUrl}/api/pdf/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await parseResponse(response);
      const contentType = String(result.headers.get("content-type") || "").toLowerCase();

      if (contentType.includes("text/html")) {
        return {
          html: await result.text(),
          blob: null,
          diagnostics: null,
          filename: ""
        };
      }

      return {
        html: "",
        blob: await result.blob(),
        diagnostics: null,
        filename: extractFilenameFromDisposition(result.headers.get("content-disposition") || "")
      };
    },
    async getHealth() {
      const response = await fetch(`${rootUrl}/api/pdf/health`);
      return parseResponse(response).then((result) => result.json());
    },
    async renderHtml(payload) {
      const result = await this.generate({ ...payload, output: "html" });
      return result.html;
    },
    async generatePdf(payload) {
      const result = await this.generate({ ...payload, output: "pdf" });
      return result.blob;
    },
    async generateModulePdf(payload) {
      const result = await this.generate({ ...payload, output: "pdf" });
      return result.blob;
    },
    async generateQuotePdf(payload) {
      const result = await this.generate({ ...payload, output: "pdf" });
      return result.blob;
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