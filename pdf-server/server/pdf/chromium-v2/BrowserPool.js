import puppeteer from "puppeteer";

export class BrowserPool {
  constructor(options = {}) {
    this.launchOptions = {
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      ...(options.launchOptions || {})
    };
    this.browserPromise = null;
  }

  async getBrowser() {
    if (!this.browserPromise) {
      this.browserPromise = puppeteer.launch(this.launchOptions);
    }
    return this.browserPromise;
  }

  async withPage(run) {
    const browser = await this.getBrowser();
    const page = await browser.newPage();
    try {
      return await run(page);
    } finally {
      await page.close();
    }
  }

  async close() {
    if (!this.browserPromise) {
      return;
    }
    const browser = await this.browserPromise;
    await browser.close();
    this.browserPromise = null;
  }
}