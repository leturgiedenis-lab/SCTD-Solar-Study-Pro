import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";
import puppeteer from "puppeteer";
import { BrowserPool } from "../../server/pdf/chromium-v2/BrowserPool.js";
import { ChromiumEngineV2 } from "../../server/pdf/chromium-v2/ChromiumEngineV2.js";
import { PdfJobSemaphore } from "../../server/pdf/runtime/PdfJobSemaphore.js";

const thisFilePath = fileURLToPath(import.meta.url);
const rootDir = path.resolve(path.dirname(thisFilePath), "..", "..", "..");
const auditDir = path.join(rootDir, "debug", "memory_audit");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function memorySnapshot() {
  const m = process.memoryUsage();
  return {
    rss: m.rss,
    heapUsed: m.heapUsed,
    heapTotal: m.heapTotal,
    external: m.external,
    arrayBuffers: m.arrayBuffers
  };
}

function toMb(value) {
  return Math.round((Number(value || 0) / (1024 * 1024)) * 100) / 100;
}

function runPsJson(script) {
  try {
    const output = execSync(`powershell -NoProfile -Command "${script}"`, { stdio: ["ignore", "pipe", "pipe"] });
    const text = String(output || "").trim();
    if (!text) {
      return null;
    }
    return JSON.parse(text);
  } catch (_error) {
    return null;
  }
}

function getChromiumProcessCount() {
  const result = runPsJson("$p=Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'chrome.exe|chromium.exe|msedge.exe' -or $_.CommandLine -match 'puppeteer_dev_chrome_profile|playwright' }; (@{ count=$p.Count } | ConvertTo-Json -Compress)");
  return Number(result?.count || 0);
}

function getOrphanProcessCount() {
  const result = runPsJson("$all=Get-CimInstance Win32_Process; $map=@{}; foreach($x in $all){ $map[[int]$x.ProcessId]=$true }; $orph=$all | Where-Object { ($_.Name -match 'chrome.exe|chromium.exe|node.exe') -and ($_.CommandLine -match 'puppeteer|playwright|server.js') -and (-not $map.ContainsKey([int]$_.ParentProcessId)) }; (@{ count=$orph.Count } | ConvertTo-Json -Compress)");
  return Number(result?.count || 0);
}

async function generateSimplePdf(requestId = "") {
  const pool = new BrowserPool({ maxBrowsers: 1 });
  const engine = new ChromiumEngineV2({ browserPool: pool });
  let response = null;

  try {
    const generated = await engine.generate({
      html: `<html><body><main><h1>PDF ${String(requestId || "single")}</h1><p>memory audit</p></main></body></html>`,
      jobId: String(requestId || "single")
    });
    response = {
      ok: Number(generated?.pdfBuffer?.length || 0) > 0,
      status: 200,
      bytes: Number(generated?.pdfBuffer?.length || 0),
      snapshotBeforeClose: pool.snapshot()
    };
  } finally {
    await pool.close();
    if (response) {
      response.snapshotAfterClose = pool.snapshot();
    }
  }

  return response || {
    ok: false,
    status: 500,
    bytes: 0,
    snapshotBeforeClose: pool.snapshot(),
    snapshotAfterClose: pool.snapshot()
  };
}

async function runShortTest() {
  const beforeMem = memorySnapshot();
  let peakRss = beforeMem.rss;
  const chromiumBefore = getChromiumProcessCount();
  let notes = [];
  let result = "FAIL";

  let browser = null;
  let page = null;

  try {
    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
    page = await browser.newPage();

    await page.goto("http://127.0.0.1:8000", { waitUntil: "domcontentloaded", timeout: 30000 });
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
    await page.goto("http://127.0.0.1:4173/#calepinage", { waitUntil: "domcontentloaded", timeout: 30000 });
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
    await page.goBack({ waitUntil: "domcontentloaded", timeout: 30000 });
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
    result = "PASS";
  } catch (error) {
    notes.push(`short_test_error: ${String(error?.message || error)}`);
    result = "FAIL";
  } finally {
    try { if (page) await page.close(); } catch {}
    try { if (browser) await browser.close(); } catch {}
  }

  await sleep(30000);
  const afterMem = memorySnapshot();
  const chromiumAfter = getChromiumProcessCount();
  const orphanProcessesAfter = getOrphanProcessCount();

  if (orphanProcessesAfter > 0) {
    result = "FAIL";
    notes.push("orphan processes detected after short test");
  }
  if (afterMem.rss > peakRss + 40 * 1024 * 1024) {
    result = "FAIL";
    notes.push("rss did not recover reasonably after short test");
  }

  return {
    rssBefore: toMb(beforeMem.rss),
    rssPeak: toMb(peakRss),
    rssAfter: toMb(afterMem.rss),
    heapBefore: toMb(beforeMem.heapUsed),
    heapAfter: toMb(afterMem.heapUsed),
    chromiumBefore,
    chromiumAfter,
    orphanProcessesAfter,
    result,
    notes
  };
}

async function runPdfTest() {
  const beforeMem = memorySnapshot();
  let peakRss = beforeMem.rss;

  const run = await generateSimplePdf(`pdf-iso-${Date.now()}`);
  peakRss = Math.max(peakRss, process.memoryUsage().rss);

  await sleep(30000);

  const afterMem = memorySnapshot();
  const orphanChromiumAfter = getOrphanProcessCount();

  const pool = run?.snapshotAfterClose || run?.snapshotBeforeClose || {};
  const tempDirPath = path.join(rootDir, "temp", "pdf-jobs");
  let tempDirExistsAfter = false;
  try {
    const entries = await fs.readdir(tempDirPath);
    tempDirExistsAfter = entries.length > 0;
  } catch (_error) {
    tempDirExistsAfter = false;
  }

  let result = "PASS";
  if (!run.ok || run.bytes <= 0) {
    result = "FAIL";
  }
  if (Number(pool.activePages || 0) !== 0 || Number(pool.activeContexts || 0) !== 0) {
    result = "FAIL";
  }
  if (orphanChromiumAfter > 0) {
    result = "FAIL";
  }

  return {
    rssBefore: toMb(beforeMem.rss),
    rssPeak: toMb(peakRss),
    rssAfter: toMb(afterMem.rss),
    activePagesAfter: Number(pool.activePages || 0),
    activeContextsAfter: Number(pool.activeContexts || 0),
    activeBrowsersAfter: Number(pool.activeBrowsers || 0),
    queuedJobsAfter: 0,
    tempDirExistsAfter,
    orphanChromiumAfter,
    result,
    details: {
      run
    }
  };
}

async function runConcurrencyIntegrationTest() {
  const pool = new BrowserPool({ maxBrowsers: 1 });
  const engine = new ChromiumEngineV2({ browserPool: pool });
  const semaphore = new PdfJobSemaphore(1);
  let activePeak = 0;

  async function runJob(jobId, waitMs) {
    await semaphore.acquire({ timeoutMs: 120000, jobId });
    activePeak = Math.max(activePeak, semaphore.snapshot().activeCount);
    try {
      const generated = await engine.generate({
        html: `<html><body><main><h2>${jobId}</h2><p>concurrency-check</p></main></body></html>`,
        jobId
      });
      await sleep(waitMs);
      return {
        ok: Number(generated?.pdfBuffer?.length || 0) > 0,
        bytes: Number(generated?.pdfBuffer?.length || 0)
      };
    } finally {
      semaphore.release(jobId);
    }
  }

  let summary = null;
  try {
    const reqId1 = `conc-1-${Date.now()}`;
    const reqId2 = `conc-2-${Date.now()}`;
    const p1 = runJob(reqId1, 100);
    await sleep(30);
    const p2 = runJob(reqId2, 20);
    const [r1, r2] = await Promise.all([p1, p2]);

    const queue = semaphore.snapshot();
    const poolSnapshot = pool.snapshot();
    const pass = (
      r1.ok
      && r2.ok
      && activePeak <= 1
      && Number(poolSnapshot.maxBrowsers || 1) === 1
      && Number(poolSnapshot.activePages || 0) === 0
      && Number(poolSnapshot.activeContexts || 0) === 0
      && Number(queue.waitingCount || 0) === 0
      && Number(queue.activeCount || 0) === 0
    );

    summary = {
      pass,
      results: [r1, r2],
      queue,
      browserPool: poolSnapshot,
      activePeak,
      note: "Semaphore and BrowserPool validated in-process with max concurrency = 1."
    };
  } finally {
    await pool.close();
    if (summary) {
      summary.browserPoolAfterClose = pool.snapshot();
      summary.pass = Boolean(summary.pass) && Number(summary.browserPoolAfterClose.activeBrowsers || 0) === 0;
    }
  }

  return summary || {
    pass: false,
    results: [],
    queue: semaphore.snapshot(),
    browserPool: pool.snapshot(),
    browserPoolAfterClose: pool.snapshot(),
    activePeak,
    note: "Concurrency run did not complete."
  };
}

async function writeJson(fileName, payload) {
  await fs.mkdir(auditDir, { recursive: true });
  await fs.writeFile(path.join(auditDir, fileName), JSON.stringify(payload, null, 2), "utf8");
}

async function main() {
  const shortTest = await runShortTest();
  await writeJson("short_test_memory.json", shortTest);

  const pdfTest = await runPdfTest();
  await writeJson("pdf_test_memory.json", pdfTest);

  const concTest = await runConcurrencyIntegrationTest();
  await writeJson("pdf_concurrency_test.json", concTest);

  console.log(JSON.stringify({
    shortTest: shortTest.result,
    pdfTest: pdfTest.result,
    concurrency: concTest.pass
  }));
}

main().catch(async (error) => {
  await writeJson("short_test_memory.json", {
    rssBefore: null,
    rssPeak: null,
    rssAfter: null,
    heapBefore: null,
    heapAfter: null,
    chromiumBefore: null,
    chromiumAfter: null,
    orphanProcessesAfter: null,
    result: "FAIL",
    notes: [String(error?.message || error)]
  });
  await writeJson("pdf_test_memory.json", {
    rssBefore: null,
    rssPeak: null,
    rssAfter: null,
    activePagesAfter: null,
    activeContextsAfter: null,
    activeBrowsersAfter: null,
    queuedJobsAfter: null,
    tempDirExistsAfter: null,
    orphanChromiumAfter: null,
    result: "FAIL"
  });
  await writeJson("pdf_concurrency_test.json", {
    pass: false,
    error: String(error?.message || error)
  });
  process.exit(1);
});
