import express from "express";

function buildDownloadName(documentType = "full-report", data = {}) {
  const reference = String(data?.document?.reference || data?.project?.reference || "SCTD").replace(/[^a-zA-Z0-9_-]+/g, "_");
  if (documentType === "quote") {
    return `SCTD_Devis_${reference}.pdf`;
  }
  return `SCTD_Etude_${reference}.pdf`;
}

export function createPdfRouter({ pdfService }) {
  const router = express.Router();

  router.get("/health", (_request, response) => {
    response.json({ status: "ok", engine: "chromium", renderer: process.env.PDF_RENDERER || "puppeteer" });
  });

  router.post("/render-html", async (request, response, next) => {
    try {
      const html = pdfService.renderHtml(request.body || {});
      response.type("html").send(html);
    } catch (error) {
      next(error);
    }
  });

  router.post("/generate", async (request, response, next) => {
    try {
      const pdf = await pdfService.generatePdf(request.body || {});
      response.setHeader("Content-Type", "application/pdf");
      response.setHeader("Content-Disposition", `attachment; filename="${buildDownloadName(request.body?.documentType, request.body?.data)}"`);
      response.send(pdf);
    } catch (error) {
      next(error);
    }
  });

  router.post("/generate-module", async (request, response, next) => {
    try {
      const pdf = await pdfService.generateModulePdf(request.body || {});
      response.setHeader("Content-Type", "application/pdf");
      response.setHeader("Content-Disposition", `attachment; filename="${buildDownloadName("module", request.body?.data)}"`);
      response.send(pdf);
    } catch (error) {
      next(error);
    }
  });

  router.post("/generate-quote", async (request, response, next) => {
    try {
      const pdf = await pdfService.generateQuotePdf(request.body || {});
      response.setHeader("Content-Type", "application/pdf");
      response.setHeader("Content-Disposition", `attachment; filename="${buildDownloadName("quote", request.body?.data)}"`);
      response.send(pdf);
    } catch (error) {
      next(error);
    }
  });

  router.post("/merge-annexes", async (request, response, next) => {
    try {
      const basePdf = Buffer.from(String(request.body?.basePdfBase64 || ""), "base64");
      const annexes = Array.isArray(request.body?.annexesBase64)
        ? request.body.annexesBase64.map((item) => Buffer.from(String(item || ""), "base64"))
        : [];
      const merged = await pdfService.mergeAnnexes(basePdf, annexes);
      response.setHeader("Content-Type", "application/pdf");
      response.setHeader("Content-Disposition", "attachment; filename=\"SCTD_Etude_Merged.pdf\"");
      response.send(merged);
    } catch (error) {
      next(error);
    }
  });

  router.use((error, _request, response, _next) => {
    response.status(500).json({
      error: error?.message || "Erreur PDF inconnue",
      details: error?.details || null
    });
  });

  return router;
}