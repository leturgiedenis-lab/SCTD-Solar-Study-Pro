import { createPuppeteerPdfOptions } from "../chromium/PuppeteerPdfOptions.js";

async function waitForPageAssets(page) {
  await page.evaluate(async () => {
    const images = Array.from(document.images || []);
    await Promise.all(images.map((image) => {
      if (image.complete) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        image.addEventListener("load", resolve, { once: true });
        image.addEventListener("error", resolve, { once: true });
      });
    }));

    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  });

  try {
    await page.waitForFunction(() => document.documentElement.dataset.pdfReady === "true", { timeout: 2500 });
  } catch (_error) {
    // Some pages do not expose a pdfReady marker. Rendering still continues.
  }
}

export class ChromiumEngineV2 {
  constructor(options = {}) {
    this.browserPool = options.browserPool;
  }

  async generate({ html = "" } = {}) {
    return this.browserPool.withPage(async (page) => {
      await page.setContent(html, { waitUntil: "networkidle0" });
      await page.emulateMediaType("print");
      await waitForPageAssets(page);

      const pageInfo = await page.evaluate(() => ({
        bodyTextLength: String(document.body?.innerText || "").trim().length,
        imageCount: document.images.length,
        pageCountHint: document.querySelectorAll(".pdf-page, [data-pdf-page], main section, .page-break").length
      }));

      const screenshot = await page.screenshot({ type: "png", fullPage: true });
      const pdfBytes = await page.pdf(createPuppeteerPdfOptions());

      return {
        pageInfo,
        screenshotBuffer: Buffer.from(screenshot),
        pdfBuffer: Buffer.from(pdfBytes)
      };
    });
  }
}