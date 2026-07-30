export class GotenbergPdfService {
  constructor(options = {}) {
    this.baseUrl = options.baseUrl || process.env.GOTENBERG_URL || "http://127.0.0.1:3000";
  }

  async generatePdf() {
    throw new Error(`Gotenberg non activé. Configurez PDF_RENDERER=gotenberg et ${this.baseUrl} lorsque le rendu Puppeteer sera validé.`);
  }
}