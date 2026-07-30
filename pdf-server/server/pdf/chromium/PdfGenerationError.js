export class PdfGenerationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "PdfGenerationError";
    this.details = details;
  }
}