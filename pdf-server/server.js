import express from "express";
import nunjucks from "nunjucks";
import path from "path";
import { fileURLToPath } from "url";

import { createPdfRouter } from "./server/pdf/routes/pdfRoutes.js";
import { PuppeteerBrowserManager } from "./server/pdf/chromium/PuppeteerBrowserManager.js";
import { ChromiumPdfService } from "./server/pdf/chromium/ChromiumPdfService.js";
import { PdfAssetResolver } from "./server/pdf/chromium/PdfAssetResolver.js";
import { PdfTemporaryFileService } from "./server/pdf/chromium/PdfTemporaryFileService.js";
import { PdfMergeService } from "./server/pdf/chromium/PdfMergeService.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const templatesDir = path.join(__dirname, "server", "pdf", "templates");

const app = express();
const port = Number(process.env.PDF_SERVER_PORT || 4174);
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

const browserManager = new PuppeteerBrowserManager();
const assetResolver = new PdfAssetResolver({
  rootDir,
  frontendBaseUrl,
  assetsBaseUrl: `http://127.0.0.1:${port}/api/pdf/assets`
});
const temporaryFileService = new PdfTemporaryFileService({ rootDir });
const mergeService = new PdfMergeService();
const pdfService = new ChromiumPdfService({
  nunjucksEnv,
  browserManager,
  assetResolver,
  temporaryFileService,
  mergeService,
  templatesDir
});

app.use("/api/pdf/assets", express.static(templatesDir));
app.use("/api/pdf", createPdfRouter({ pdfService }));

app.listen(port, () => {
  console.log(`[pdf-server] listening on http://127.0.0.1:${port}`);
});