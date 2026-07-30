import fs from "fs/promises";
import os from "os";
import path from "path";

export class PdfTemporaryFileService {
  constructor(options = {}) {
    this.rootDir = options.rootDir || process.cwd();
  }

  async writeBuffer(buffer, fileName = `sctd-${Date.now()}.pdf`) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "sctd-pdf-"));
    const filePath = path.join(directory, fileName);
    await fs.writeFile(filePath, buffer);
    return filePath;
  }

  async cleanup(filePath) {
    if (!filePath) {
      return;
    }
    await fs.rm(path.dirname(filePath), { recursive: true, force: true });
  }
}