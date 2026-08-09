import puppeteer from "puppeteer";

export class BrowserPool {
  constructor(options = {}) {
    this.launchOptions = {
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      ...(options.launchOptions || {})
    };
    const parsedLimit = Number.parseInt(String(options.maxBrowsers ?? "1"), 10);
    this.maxBrowsers = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? parsedLimit : 1;
    this.browserEntries = [];
    this.metrics = {
      activeBrowsers: 0,
      activeContexts: 0,
      activePages: 0,
      browserRestarts: 0,
      browserFailures: 0
    };
  }

  _browserConnected(browser) {
    if (!browser) {
      return false;
    }
    if (typeof browser.isConnected === "function") {
      return browser.isConnected();
    }
    return true;
  }

  _isBrowserHealthy(entry) {
    return Boolean(entry && entry.healthy && entry.browser && this._browserConnected(entry.browser));
  }

  async _createBrowserEntry() {
    const browser = await puppeteer.launch(this.launchOptions);
    const entry = {
      id: `browser-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      browser,
      healthy: true,
      activeContexts: 0,
      activePages: 0
    };

    browser.on("disconnected", () => {
      entry.healthy = false;
      entry.activeContexts = 0;
      entry.activePages = 0;
      this._refreshActiveBrowsersMetric();
    });

    this.browserEntries.push(entry);
    this._refreshActiveBrowsersMetric();
    return entry;
  }

  _refreshActiveBrowsersMetric() {
    this.metrics.activeBrowsers = this.browserEntries.filter((entry) => this._isBrowserHealthy(entry)).length;
  }

  async _closeBrowserEntry(entry) {
    if (!entry) {
      return;
    }
    entry.healthy = false;
    try {
      if (entry.browser && this._browserConnected(entry.browser)) {
        await entry.browser.close();
      }
    } catch (_error) {
      // best effort
    }
    const index = this.browserEntries.indexOf(entry);
    if (index >= 0) {
      this.browserEntries.splice(index, 1);
    }
    this._refreshActiveBrowsersMetric();
  }

  async _restartBrowserEntry(entry) {
    await this._closeBrowserEntry(entry);
    this.metrics.browserRestarts += 1;
  }

  async _getBrowserEntry() {
    const healthy = this.browserEntries.find((entry) => this._isBrowserHealthy(entry));
    if (healthy) {
      return healthy;
    }

    if (this.browserEntries.length < this.maxBrowsers) {
      return this._createBrowserEntry();
    }

    // If all entries are stale/unhealthy, force-close and recreate one entry.
    const staleEntries = [...this.browserEntries];
    for (const entry of staleEntries) {
      await this._closeBrowserEntry(entry);
    }
    return this._createBrowserEntry();
  }

  _isRecoverableBrowserError(error) {
    const message = String(error?.message || "").toLowerCase();
    return (
      message.includes("target closed")
      || message.includes("session closed")
      || message.includes("browser has disconnected")
      || message.includes("protocol error")
    );
  }

  snapshot() {
    this._refreshActiveBrowsersMetric();
    return {
      maxBrowsers: this.maxBrowsers,
      activeBrowsers: this.metrics.activeBrowsers,
      activeContexts: this.metrics.activeContexts,
      activePages: this.metrics.activePages,
      browserRestarts: this.metrics.browserRestarts,
      browserFailures: this.metrics.browserFailures
    };
  }

  async withPage(run, { jobId = "unknown" } = {}) {
    const entry = await this._getBrowserEntry();
    let context = null;
    let page = null;

    try {
      if (typeof entry.browser.createBrowserContext === "function") {
        context = await entry.browser.createBrowserContext();
      } else {
        context = await entry.browser.newContext();
      }
      entry.activeContexts += 1;
      this.metrics.activeContexts += 1;

      page = await context.newPage();
      entry.activePages += 1;
      this.metrics.activePages += 1;

      return await run({ browser: entry.browser, context, page, jobId });
    } catch (error) {
      if (this._isRecoverableBrowserError(error)) {
        this.metrics.browserFailures += 1;
        await this._restartBrowserEntry(entry);
      }
      throw error;
    } finally {
      if (page) {
        try {
          if (!page.isClosed()) {
            await page.close();
          }
        } catch (_error) {
          // best effort
        }
        entry.activePages = Math.max(0, entry.activePages - 1);
        this.metrics.activePages = Math.max(0, this.metrics.activePages - 1);
      }

      if (context) {
        try {
          await context.close();
        } catch (_error) {
          // best effort
        }
        entry.activeContexts = Math.max(0, entry.activeContexts - 1);
        this.metrics.activeContexts = Math.max(0, this.metrics.activeContexts - 1);
      }

      this._refreshActiveBrowsersMetric();
    }
  }

  async close() {
    const entries = [...this.browserEntries];
    for (const entry of entries) {
      await this._closeBrowserEntry(entry);
    }
    this.metrics.activeContexts = 0;
    this.metrics.activePages = 0;
  }
}