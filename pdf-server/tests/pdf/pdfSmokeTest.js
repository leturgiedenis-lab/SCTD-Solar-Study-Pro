import { createPuppeteerPdfOptions } from "../../server/pdf/chromium/PuppeteerPdfOptions.js";

async function main() {
  const options = createPuppeteerPdfOptions();
  if (options.format !== "A4" || options.displayHeaderFooter !== false) {
    throw new Error("Invalid Puppeteer PDF options");
  }
  console.log(JSON.stringify({ ok: true, renderer: process.env.PDF_RENDERER || "puppeteer" }));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});