import fs from "fs/promises";
import path from "path";

export function parsePositiveInt(value, fallback = 1) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
}

export function buildJobId(prefix = "pdf") {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function ensureJobTempDir(rootDir, jobId) {
  const tempDir = path.join(rootDir, "temp", "pdf-jobs", String(jobId || "unknown"));
  await fs.mkdir(tempDir, { recursive: true });
  return tempDir;
}

export async function safeRemoveTempDir(tempDir) {
  if (!tempDir) {
    return;
  }
  await fs.rm(tempDir, { recursive: true, force: true });
}

export function getMemoryUsageSnapshot() {
  const usage = process.memoryUsage();
  return {
    rss: usage.rss,
    heapUsed: usage.heapUsed,
    heapTotal: usage.heapTotal,
    external: usage.external,
    arrayBuffers: usage.arrayBuffers
  };
}
