export class PdfJobSemaphore {
  constructor(limit) {
    const parsed = Number.parseInt(String(limit ?? "1"), 10);
    this.limit = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
    this.activeJobIds = new Set();
    this.waiting = [];
  }

  snapshot() {
    return {
      limit: this.limit,
      activeCount: this.activeJobIds.size,
      waitingCount: this.waiting.length,
      activeJobIds: Array.from(this.activeJobIds)
    };
  }

  async acquire({ timeoutMs = 120000, jobId = "unknown" } = {}) {
    const waitMs = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
      ? Number(timeoutMs)
      : 120000;

    if (this.activeJobIds.size < this.limit) {
      this.activeJobIds.add(jobId);
      return;
    }

    await new Promise((resolve, reject) => {
      const waiter = {
        jobId,
        resolve: () => {
          if (waiter.timer) {
            clearTimeout(waiter.timer);
          }
          resolve();
        },
        reject: (error) => {
          if (waiter.timer) {
            clearTimeout(waiter.timer);
          }
          reject(error);
        },
        timer: null
      };

      waiter.timer = setTimeout(() => {
        const index = this.waiting.indexOf(waiter);
        if (index >= 0) {
          this.waiting.splice(index, 1);
        }
        const timeoutError = new Error("PDF_JOB_QUEUE_TIMEOUT");
        timeoutError.code = "PDF_JOB_QUEUE_TIMEOUT";
        timeoutError.jobId = jobId;
        waiter.reject(timeoutError);
      }, waitMs);

      this.waiting.push(waiter);
    });

    this.activeJobIds.add(jobId);
  }

  release(jobId = "unknown") {
    this.activeJobIds.delete(jobId);

    if (this.activeJobIds.size >= this.limit) {
      return;
    }

    const waiter = this.waiting.shift();
    if (!waiter) {
      return;
    }

    waiter.resolve();
  }
}
