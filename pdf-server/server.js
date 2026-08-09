import express from "express";
import nunjucks from "nunjucks";
import path from "path";
import { fileURLToPath } from "url";

import { createPdfRouter } from "./server/pdf/routes/pdfRoutes.js";
import { BrowserPool } from "./server/pdf/chromium-v2/BrowserPool.js";
import { ChromiumEngineV2 } from "./server/pdf/chromium-v2/ChromiumEngineV2.js";
import { HtmlRendererV2 } from "./server/pdf/chromium-v2/HtmlRendererV2.js";
import { AssetResolver } from "./server/pdf/chromium-v2/AssetResolver.js";
import { PdfDiagnostics } from "./server/pdf/chromium-v2/PdfDiagnostics.js";
import { PdfPipeline } from "./server/pdf/chromium-v2/PdfPipeline.js";
import { PdfTemporaryFileService } from "./server/pdf/chromium/PdfTemporaryFileService.js";
import { PdfMergeService } from "./server/pdf/chromium/PdfMergeService.js";
import { PdfJobSemaphore } from "./server/pdf/runtime/PdfJobSemaphore.js";
import { parsePositiveInt } from "./server/pdf/runtime/PdfJobRuntimeUtils.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const templatesDir = path.join(__dirname, "server", "pdf", "templates");

const app = express();
const port = Number(process.env.PDF_SERVER_PORT || 4174);
const maxConcurrentPdfJobs = parsePositiveInt(process.env.MAX_CONCURRENT_PDF_JOBS || "1", 1);
const pdfJobQueueTimeoutMs = parsePositiveInt(process.env.PDF_JOB_QUEUE_TIMEOUT_MS || "120000", 120000);
const frontendBaseUrl = process.env.SCTD_FRONTEND_BASE_URL || "http://127.0.0.1:8000";
const allowedOrigins = new Set([
  "http://127.0.0.1:8000",
  "http://localhost:8000",
  "http://127.0.0.1:8010",
  "http://localhost:8010",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  frontendBaseUrl
]);

app.use((request, response, next) => {
  const origin = request.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    response.header("Access-Control-Allow-Origin", origin);
  }
  response.header("Access-Control-Allow-Headers", "Content-Type");
  response.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (request.method === "OPTIONS") {
    response.sendStatus(204);
    return;
  }
  next();
});

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

const nunjucksEnv = nunjucks.configure(templatesDir, {
  autoescape: true,
  noCache: true,
  express: app
});

const browserPool = new BrowserPool({
  maxBrowsers: maxConcurrentPdfJobs
});
const pdfSemaphore = new PdfJobSemaphore(maxConcurrentPdfJobs);
const assetResolver = new AssetResolver({
  rootDir,
  frontendBaseUrl,
  assetsBaseUrl: `http://127.0.0.1:${port}/api/pdf/assets`
});
const temporaryFileService = new PdfTemporaryFileService({ rootDir });
const mergeService = new PdfMergeService();
const htmlRenderer = new HtmlRendererV2({
  nunjucksEnv,
  assetResolver
});
const chromiumEngine = new ChromiumEngineV2({
  browserPool
});
const pdfDiagnostics = new PdfDiagnostics({
  debugDir: path.join(__dirname, "debug"),
  assetResolver,
  temporaryFileService
});
const pdfService = new PdfPipeline({
  htmlRenderer,
  chromiumEngine,
  diagnostics: pdfDiagnostics,
  mergeService
});

app.use("/api/pdf/assets", express.static(templatesDir));
app.use("/api/pdf", createPdfRouter({
  pdfService,
  browserPool,
  pdfSemaphore,
  rootDir,
  queueTimeoutMs: pdfJobQueueTimeoutMs,
  memoryAuditEnabled: String(process.env.PDF_MEMORY_AUDIT || "").toLowerCase() === "true"
}));

app.listen(port, () => {
  console.log(`[pdf-server] MAX_CONCURRENT_PDF_JOBS=${maxConcurrentPdfJobs}`);
  console.log(`[pdf-server] PDF_JOB_QUEUE_TIMEOUT_MS=${pdfJobQueueTimeoutMs}`);
  console.log(`[pdf-server] listening on http://127.0.0.1:${port}`);
});