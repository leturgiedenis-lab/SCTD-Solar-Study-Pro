import { SCTD_PDF_TEMPLATE_VERSION } from "./SCTDPdfTokens.js";

export class SCTDPdfDocument {
  constructor(doc, metadata = {}) {
    this.doc = doc;
    this.metadata = {
      title: metadata.title || "SCTD Etude Photovoltaique",
      subject: metadata.subject || "Etude Photovoltaique",
      author: metadata.author || "SCTD INDUSTRIES",
      creator: metadata.creator || "SCTD Solar Study Pro",
      keywords: metadata.keywords || "SCTD, photovoltaïque, devis",
      templateVersion: SCTD_PDF_TEMPLATE_VERSION,
      ...metadata
    };
    this.pages = [];
  }

  registerPage(pageConfig) {
    this.pages.push({ ...pageConfig });
  }

  applyMetadata() {
    this.doc.setProperties({
      title: this.metadata.title,
      subject: this.metadata.subject,
      author: this.metadata.author,
      creator: `${this.metadata.creator} - Template ${this.metadata.templateVersion}`,
      keywords: this.metadata.keywords
    });
  }

  getRegisteredPages() {
    return [...this.pages];
  }
}
