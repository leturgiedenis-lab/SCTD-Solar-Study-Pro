import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const thisFilePath = fileURLToPath(import.meta.url);
const rootDir = path.resolve(path.dirname(thisFilePath), "..", "..");

async function assertExists(filePath) {
  await fs.access(filePath);
}

async function main() {
  const required = [
    path.join(rootDir, "server.js"),
    path.join(rootDir, "server", "pdf", "chromium-v2", "ChromiumEngineV2.js"),
    path.join(rootDir, "server", "pdf", "chromium-v2", "HtmlRendererV2.js"),
    path.join(rootDir, "server", "pdf", "chromium-v2", "BrowserPool.js"),
    path.join(rootDir, "server", "pdf", "chromium-v2", "PdfPipeline.js"),
    path.join(rootDir, "server", "pdf", "chromium-v2", "PdfDiagnostics.js"),
    path.join(rootDir, "server", "pdf", "routes", "pdfRoutes.js"),
    path.join(rootDir, "server", "pdf", "templates", "core", "document.html"),
    path.join(rootDir, "server", "pdf", "templates", "partials", "quote.html")
  ];

  for (const item of required) {
    await assertExists(item);
  }

  console.log(JSON.stringify({ ok: true, checked: required.length }));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});