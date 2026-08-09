import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { runPdfSemaphoreTest } from "./pdfSemaphoreTest.js";
import { runBrowserPoolTest } from "./browserPoolTest.js";
import { runPdfBufferCleanupTest } from "./pdfBufferCleanupTest.js";
import { runPdfConcurrencyTest } from "./pdfConcurrencyTest.js";

const thisFilePath = fileURLToPath(import.meta.url);
const rootDir = path.resolve(path.dirname(thisFilePath), "..", "..", "..");
const auditDir = path.join(rootDir, "debug", "memory_audit");

async function writeJson(fileName, payload) {
  await fs.mkdir(auditDir, { recursive: true });
  await fs.writeFile(path.join(auditDir, fileName), JSON.stringify(payload, null, 2), "utf8");
}

async function main() {
  const semaphore = await runPdfSemaphoreTest();
  await writeJson("pdf_semaphore_test.json", semaphore);

  const browserPool = await runBrowserPoolTest();
  await writeJson("browser_pool_test.json", browserPool);

  const bufferCleanup = await runPdfBufferCleanupTest();
  await writeJson("pdf_buffer_cleanup_test.json", bufferCleanup);

  const concurrency = await runPdfConcurrencyTest();
  await writeJson("pdf_concurrency_test.json", concurrency);

  const summary = {
    semaphorePass: Boolean(semaphore?.pass),
    browserPoolPass: Boolean(browserPool?.pass),
    bufferCleanupPass: Boolean(bufferCleanup?.pass),
    concurrencyPass: Boolean(concurrency?.pass)
  };
  await writeJson("pdf_stability_tests_summary.json", summary);

  console.log(JSON.stringify(summary));
  if (!summary.semaphorePass || !summary.browserPoolPass || !summary.bufferCleanupPass || !summary.concurrencyPass) {
    process.exitCode = 1;
  }
}

main().catch(async (error) => {
  await writeJson("pdf_stability_tests_summary.json", {
    semaphorePass: false,
    browserPoolPass: false,
    bufferCleanupPass: false,
    concurrencyPass: false,
    error: String(error?.message || error)
  });
  console.error(error);
  process.exit(1);
});
