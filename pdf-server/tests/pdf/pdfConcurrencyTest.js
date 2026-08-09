import { PdfJobSemaphore } from "../../server/pdf/runtime/PdfJobSemaphore.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runPdfConcurrencyTest() {
  const semaphore = new PdfJobSemaphore(1);
  const timeline = [];
  let activePeak = 0;

  const runJob = async (jobId, workMs) => {
    timeline.push(`${jobId}:QUEUED`);
    await semaphore.acquire({ timeoutMs: 120000, jobId });
    timeline.push(`${jobId}:RUNNING`);
    activePeak = Math.max(activePeak, semaphore.snapshot().activeCount);
    try {
      await sleep(workMs);
      timeline.push(`${jobId}:DONE`);
    } finally {
      semaphore.release(jobId);
      timeline.push(`${jobId}:RELEASED`);
    }
  };

  const p1 = runJob("job1", 150);
  const p2 = runJob("job2", 20);
  await Promise.all([p1, p2]);

  const pass = (
    activePeak <= 1
    && timeline.indexOf("job1:RUNNING") < timeline.indexOf("job2:RUNNING")
    && timeline.includes("job2:QUEUED")
    && semaphore.snapshot().activeCount === 0
  );

  return {
    pass,
    activePeak,
    timeline,
    finalSnapshot: semaphore.snapshot()
  };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`) {
  runPdfConcurrencyTest()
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
