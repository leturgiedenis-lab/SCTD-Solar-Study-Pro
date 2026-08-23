import express from "express";

function sanitizeFilePart(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")
    .toUpperCase();
}

function formatFileDateToken(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return new Date().toISOString().slice(0, 10).replace(/-/g, "");
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 10).replace(/-/g, "");
  }
  if (/^\d{2}\/\d{2}\/\d{4}/.test(raw)) {
    const [day, month, year] = raw.slice(0, 10).split("/");
    return `${year}${month}${day}`;
  }
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10).replace(/-/g, "");
  }
  return sanitizeFilePart(raw) || new Date().toISOString().slice(0, 10).replace(/-/g, "");
}

export function buildDownloadName(documentType = "full-report", data = {}) {
  const lastName = sanitizeFilePart(data?.client?.lastName || "NOM");
  const firstName = sanitizeFilePart(data?.client?.firstName || "PRENOM");
  const reference = sanitizeFilePart(data?.document?.reference || data?.project?.reference || "SCTD");
  const dateToken = formatFileDateToken(data?.quote?.date || data?.document?.generatedAt || "");
  if (documentType === "quote-solar") {
    return `DEVIS-PV-${reference}-${dateToken}.pdf`;
  }
  if (documentType === "quote-battery") {
    return `DEVIS-BATTERIE-${reference}-${dateToken}.pdf`;
  }
  if (documentType === "quote") {
    return `SCTD_DEVIS_${lastName}_${firstName}_${reference}_${dateToken}.pdf`;
  }
  return `SCTD_RAPPORT_${lastName}_${firstName}_${reference}_${dateToken}.pdf`;
}

export function createPdfRouter({ pdfService }) {
  const router = express.Router();

  router.get("/health", (_request, response) => {
    response.json({ status: "ok", engine: "chromium-v2", renderer: process.env.PDF_RENDERER || "puppeteer" });
  });

  router.post("/render-html", async (request, response, next) => {
    try {
      const html = await pdfService.renderHtml({ ...(request.body || {}), output: "html" });
      response.type("html").send(html);
    } catch (error) {
      next(error);
    }
  });

  router.post("/generate", async (request, response, next) => {
    try {
      const payload = request.body || {};
      if (payload.output === "html") {
        const html = await pdfService.renderHtml(payload);
        response.type("html").send(html);
        return;
      }

      const pdf = await pdfService.generatePdf({ ...payload, output: "pdf" });
      response.setHeader("Content-Type", "application/pdf");
      response.setHeader("Content-Disposition", `attachment; filename="${buildDownloadName(payload?.documentType, payload?.data)}"`);
      response.send(pdf);
    } catch (error) {
      next(error);
    }
  });

  router.post("/generate-module", async (request, response, next) => {
    try {
      const pdf = await pdfService.generateModulePdf({ ...(request.body || {}), output: "pdf" });
      response.setHeader("Content-Type", "application/pdf");
      response.setHeader("Content-Disposition", `attachment; filename="${buildDownloadName("module", request.body?.data)}"`);
      response.send(pdf);
    } catch (error) {
      next(error);
    }
  });

  router.post("/generate-quote", async (request, response, next) => {
    try {
      const pdf = await pdfService.generateQuotePdf({ ...(request.body || {}), output: "pdf" });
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
      details: error?.details || null,
      diagnosticsPath: "pdf-server/debug/"
    });
  });

  return router;
}