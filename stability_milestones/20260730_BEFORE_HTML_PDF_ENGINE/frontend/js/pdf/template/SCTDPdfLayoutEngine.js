import { createSctdPdfPage } from "./SCTDPdfPage.js";

export const FOOTER_SAFE_ZONE_MM = 12;

export class SCTDPdfLayoutEngine {
  constructor(doc, theme, createLayoutCursor, resetLayoutCursor, addPageHeader) {
    this.doc = doc;
    this.theme = theme;
    this.createLayoutCursor = createLayoutCursor;
    this.resetLayoutCursor = resetLayoutCursor;
    this.addPageHeader = addPageHeader;
    this.layout = createLayoutCursor(doc, theme);
    this.layout.doc = doc;
  }

  getLayout() {
    return this.layout;
  }

  createPage(pageConfig, headerMeta = {}) {
    const page = createSctdPdfPage(pageConfig);
    this.doc.addPage("a4", page.orientation === "landscape" ? "landscape" : "portrait");
    this.layout = this.createLayoutCursor(this.doc, this.theme);
    this.layout.doc = this.doc;
    this.layout.headerMeta = { ...headerMeta };
    return page;
  }

  async startFirstPage(pageConfig, headerMeta = {}) {
    const page = createSctdPdfPage(pageConfig);
    if (page.orientation === "landscape") {
      this.doc.addPage("a4", "landscape");
      this.doc.deletePage(1);
      this.doc.setPage(1);
      this.layout = this.createLayoutCursor(this.doc, this.theme);
      this.layout.doc = this.doc;
    }
    this.layout.headerMeta = { ...headerMeta };
    return page;
  }

  async applyHeader(title, includeHeader = true) {
    if (!includeHeader) {
      return;
    }
    await this.addPageHeader(this.doc, this.layout, title, {
      ...(this.layout.headerMeta || {})
    });
  }
}
