import { BrowserPool } from "../../server/pdf/chromium-v2/BrowserPool.js";

export async function runBrowserPoolTest() {
  const pool = new BrowserPool({ maxBrowsers: 1 });
  let firstRunOk = false;
  let secondRunOk = false;
  let failureDetected = false;

  try {
    await pool.withPage(async ({ page }) => {
      await page.setContent("<html><body><h1>browser-pool-test</h1></body></html>");
      firstRunOk = true;
    }, { jobId: "pool-job-1" });

    // Force a recoverable browser failure in a controlled way.
    try {
      await pool.withPage(async ({ browser }) => {
        await browser.close();
        throw new Error("Target closed");
      }, { jobId: "pool-job-fail" });
    } catch (_error) {
      failureDetected = true;
    }

    await pool.withPage(async ({ page }) => {
      await page.setContent("<html><body><h1>browser-pool-test-2</h1></body></html>");
      secondRunOk = true;
    }, { jobId: "pool-job-2" });

    const beforeCloseSnapshot = pool.snapshot();
    await pool.close();
    const afterCloseSnapshot = pool.snapshot();

    const pass = (
      firstRunOk
      && secondRunOk
      && failureDetected
      && beforeCloseSnapshot.activePages === 0
      && beforeCloseSnapshot.activeContexts === 0
      && afterCloseSnapshot.activePages === 0
      && afterCloseSnapshot.activeContexts === 0
      && afterCloseSnapshot.activeBrowsers === 0
    );

    return {
      pass,
      firstRunOk,
      secondRunOk,
      failureDetected,
      beforeCloseSnapshot,
      afterCloseSnapshot
    };
  } catch (error) {
    try {
      await pool.close();
    } catch (_closeError) {
      // best effort
    }
    return {
      pass: false,
      error: String(error?.message || error),
      snapshot: pool.snapshot()
    };
  }
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`) {
  runBrowserPoolTest()
    .then((result) => {
      console.log(JSON.stringify(result));
      if (!result.pass) {
        process.exitCode = 1;
      }
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
