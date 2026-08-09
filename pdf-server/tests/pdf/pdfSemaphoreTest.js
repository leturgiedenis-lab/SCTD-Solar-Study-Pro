import { PdfJobSemaphore } from "../../server/pdf/runtime/PdfJobSemaphore.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runPdfSemaphoreTest() {
  const semaphore = new PdfJobSemaphore(1);
  const events = [];
  let maxActiveCount = 0;

  const jobA = (async () => {
    await semaphore.acquire({ timeoutMs: 5000, jobId: "jobA" });
    events.push("jobA-acquired");
    maxActiveCount = Math.max(maxActiveCount, semaphore.snapshot().activeCount);
    await sleep(120);
    semaphore.release("jobA");
    events.push("jobA-released");
  })();

  const jobB = (async () => {
    await sleep(10);
    const before = semaphore.snapshot();
    await semaphore.acquire({ timeoutMs: 5000, jobId: "jobB" });
    events.push(`jobB-acquired-after-wait-${before.waitingCount}`);
    maxActiveCount = Math.max(maxActiveCount, semaphore.snapshot().activeCount);
    semaphore.release("jobB");
    events.push("jobB-released");
  })();

  await Promise.all([jobA, jobB]);

  // Release-after-exception behavior
  let exceptionReleased = false;
  try {
    await semaphore.acquire({ timeoutMs: 5000, jobId: "jobC" });
    throw new Error("forced-jobC-error");
  } catch (_error) {
    // expected
  } finally {
    semaphore.release("jobC");
    exceptionReleased = semaphore.snapshot().activeCount === 0;
  }

  let timeoutRaised = false;
  await semaphore.acquire({ timeoutMs: 5000, jobId: "jobD" });
  try {
    await semaphore.acquire({ timeoutMs: 40, jobId: "jobE" });
  } catch (error) {
    timeoutRaised = String(error?.code || "") === "PDF_JOB_QUEUE_TIMEOUT";
  } finally {
    semaphore.release("jobD");
  }

  const finalSnapshot = semaphore.snapshot();
  const pass = (
    maxActiveCount <= 1
    && events.includes("jobA-acquired")
    && events.some((item) => item.startsWith("jobB-acquired-after-wait"))
    && exceptionReleased
    && timeoutRaised
    && finalSnapshot.activeCount === 0
  );

  return {
    pass,
    limit: 1,
    maxActiveCount,
    events,
    exceptionReleased,
    timeoutRaised,
    finalSnapshot
  };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`) {
  runPdfSemaphoreTest()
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
