import { PDFDocument } from "pdf-lib";

export class PdfMergeService {
  async mergeBuffers(buffers = []) {
    const target = await PDFDocument.create();
    for (const buffer of buffers) {
      if (!buffer || !buffer.length) {
        continue;
      }
      const source = await PDFDocument.load(buffer);
      const pages = await target.copyPages(source, source.getPageIndices());
      pages.forEach((page) => target.addPage(page));
    }
    return Buffer.from(await target.save());
  }
}