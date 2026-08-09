const DEFAULT_BASE_URL = window.SCTD_PDF_SERVER_URL || "http://127.0.0.1:4174";
const DEFAULT_DIAGNOSTICS_PATH = "pdf-server/debug/";
const TRANSIENT_FETCH_RETRY_DELAYS_MS = [250, 500, 900];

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

    const detail = payload?.detail;
    const detailMessage = typeof detail === "string"
      ? detail
      : (detail && typeof detail === "object" ? detail.error : "");
    const message = payload?.error || detailMessage || rawBody || `HTTP ${response.status}`;
    const error = new Error(message);
    error.details = payload?.details || detail || null;
    error.responseStatus = Number(response.status || 0) || null;
    error.diagnosticsPath = payload?.diagnosticsPath || DEFAULT_DIAGNOSTICS_PATH;
    throw error;
  }
  return response;
}

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function fetchWithRetries(url, options = {}) {
  let lastError = null;
  const attempts = TRANSIENT_FETCH_RETRY_DELAYS_MS.length + 1;

  for (let index = 0; index < attempts; index += 1) {
    try {
      return await fetch(url, options);
    } catch (error) {
      lastError = error;
      if (index >= attempts - 1) {
        break;
      }
      await delay(TRANSIENT_FETCH_RETRY_DELAYS_MS[index]);
    }
  }

  const wrapped = new Error("NetworkError when attempting to fetch resource.");
  wrapped.cause = lastError || null;
  wrapped.diagnosticsPath = DEFAULT_DIAGNOSTICS_PATH;
  throw wrapped;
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
      const expectedOutput = String(payload?.output || "pdf").toLowerCase();
      const response = await fetchWithRetries(`${rootUrl}/api/pdf/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await parseResponse(response);
      const contentType = String(result.headers.get("content-type") || "").toLowerCase();

      if (expectedOutput === "html") {
        return {
          html: await result.text(),
          blob: null,
          diagnostics: null,
          filename: ""
        };
      }

      if (!contentType.includes("application/pdf")) {
        const bodyPreview = await result.text();
        const error = new Error("PDF_INVALID_MIME_TYPE");
        error.code = "PDF_INVALID_MIME_TYPE";
        error.details = {
          endpoint: "/api/pdf/generate",
          responseStatus: result.status,
          contentType,
          bodyPreview: String(bodyPreview || "").slice(0, 400)
        };
        throw error;
      }

      const pdfBlob = await result.blob();
      if (!(pdfBlob instanceof Blob) || pdfBlob.size <= 0) {
        const error = new Error("PDF_EMPTY_FILE");
        error.code = "PDF_EMPTY_FILE";
        error.details = {
          endpoint: "/api/pdf/generate",
          responseStatus: result.status,
          contentType,
          blobSize: Number(pdfBlob?.size || 0)
        };
        throw error;
      }

      return {
        html: "",
        blob: pdfBlob,
        diagnostics: null,
        filename: extractFilenameFromDisposition(result.headers.get("content-disposition") || "")
      };
    },
    async prepare() {
      const response = await fetchWithRetries(`${rootUrl}/api/pdf/prepare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      return parseResponse(response).then((result) => result.json());
    },
    async getHealth() {
      const response = await fetchWithRetries(`${rootUrl}/api/pdf/health`);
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
    async generatePng(payload) {
      const result = await this.generate({ ...payload, output: "png" });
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
      const response = await fetchWithRetries(`${rootUrl}/api/pdf/merge-annexes`, {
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