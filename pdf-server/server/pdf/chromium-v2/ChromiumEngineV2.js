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

  async generate({ html = "", jobId = "unknown" } = {}) {
    let screenshotBuffers = [];
    let renderedPages = [];
    let pdfBuffer = null;

    try {
      return await this.browserPool.withPage(async ({ page }) => {
        await page.setContent(html, { waitUntil: "networkidle0" });
        await page.emulateMediaType("print");
        await waitForPageAssets(page);

        const pageInfo = await page.evaluate(() => ({
          bodyTextLength: String(document.body?.innerText || "").trim().length,
          imageCount: document.images.length,
          pageCountHint: document.querySelectorAll(".pdf-page, [data-pdf-page], main section, .page-break").length
        }));
        renderedPages.push(pageInfo);

        let screenshot = Buffer.alloc(0);
        try {
          // Full-page screenshots are diagnostic only and can destabilize Chromium on heavy pages.
          // Keep rendering robust by making this step best-effort.
          screenshot = await page.screenshot({ type: "png", fullPage: false });
        } catch (error) {
          console.warn("[pdf-server] screenshot capture skipped:", error?.message || error);
        }
        screenshotBuffers.push(screenshot || Buffer.alloc(0));
        const pdfBytes = await page.pdf(createPuppeteerPdfOptions());
        pdfBuffer = Buffer.isBuffer(pdfBytes) ? pdfBytes : Buffer.from(pdfBytes || []);

        return {
          pageInfo,
          screenshotBuffer: Buffer.isBuffer(screenshot) ? screenshot : Buffer.from(screenshot || []),
          pdfBuffer
        };
      }, { jobId });
    } finally {
      screenshotBuffers = [];
      renderedPages = [];
      pdfBuffer = null;
    }
  }
}