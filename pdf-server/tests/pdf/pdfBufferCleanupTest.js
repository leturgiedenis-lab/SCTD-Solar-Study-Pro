import { BrowserPool } from "../../server/pdf/chromium-v2/BrowserPool.js";
import { ChromiumEngineV2 } from "../../server/pdf/chromium-v2/ChromiumEngineV2.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runPdfBufferCleanupTest() {
  const pool = new BrowserPool({ maxBrowsers: 1 });
  const engine = new ChromiumEngineV2({ browserPool: pool });

  let result = null;
  try {
    const generated = await engine.generate({
      html: "<html><body><main><section><h1>PDF Cleanup</h1><p>minimal</p></section></main></body></html>",
      jobId: "buffer-cleanup"
    });
    result = {
      pdfBytes: Number(generated?.pdfBuffer?.length || 0),
      screenshotBytes: Number(generated?.screenshotBuffer?.length || 0)
    };

    await sleep(30000);
    const afterSnapshot = pool.snapshot();

    await pool.close();
    const closedSnapshot = pool.snapshot();

    const pass = (
      result.pdfBytes > 0
      && afterSnapshot.activePages === 0
      && afterSnapshot.activeContexts === 0
      && closedSnapshot.activeBrowsers === 0
    );

    return {
      pass,
      result,
      afterSnapshot,
      closedSnapshot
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
  runPdfBufferCleanupTest()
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
