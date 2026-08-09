import fs from "fs/promises";
import path from "path";

function issue(level, code, message, details = null) {
  return { level, code, message, details };
}

function stringifyError(error) {
  if (!error) {
    return "";
  }
  if (error instanceof Error) {
    return `${error.name}: ${error.message}${error.stack ? `\n${error.stack}` : ""}`;
  }
  return String(error);
}

function extractSectionHtml(html = "", sectionKey = "") {
  const source = String(html || "");
  const startMarker = `<!-- PDF_SECTION_START:${sectionKey} -->`;
  const endMarker = `<!-- PDF_SECTION_END:${sectionKey} -->`;
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker);
  if (start < 0 || end < 0 || end <= start) {
    return "";
  }
  return source.slice(start + startMarker.length, end).trim();
}

function buildRenderedSections(html = "") {
  return [
    { key: "panel_layout", html: extractSectionHtml(html, "panel_layout") },
    { key: "financial_analysis", html: extractSectionHtml(html, "financial_analysis") }
  ].map((entry) => ({
    key: entry.key,
    rendered: entry.html.length > 0,
    htmlLength: entry.html.length,
    pageCount: entry.html.includes('class="pdf-page"') ? 1 : 0,
    imageCount: (entry.html.match(/<img\b/gi) || []).length
  }));
}

async function ensureDebugDir(debugDir) {
  await fs.mkdir(debugDir, { recursive: true });
}

export class PdfDiagnostics {
  constructor(options = {}) {
    this.debugDir = options.debugDir;
    this.assetResolver = options.assetResolver;
  }

  analyze({ payload = {}, viewModel = {}, html = "", pageInfo = null, pdfBuffer = null } = {}) {
    const issues = [];
    const assets = this.assetResolver.collectAssets(viewModel);

    if (!Array.isArray(payload?.modules) || payload.modules.length === 0) {
      issues.push(issue("error", "payload.modules", "Le payload PDF ne contient aucun module."));
    }
    if (!viewModel || typeof viewModel !== "object") {
      issues.push(issue("error", "viewmodel.invalid", "Le ViewModel PDF est invalide."));
    }
    if (!String(viewModel?.document?.reference || "").trim()) {
      issues.push(issue("error", "viewmodel.document.reference", "La reference document est absente."));
    }
    if (!String(html || "").includes("<html")) {
      issues.push(issue("error", "html.invalid", "Le HTML genere est vide ou incomplet."));
    }

    assets.forEach((asset) => {
      if (!asset.url) {
        issues.push(issue("warning", `asset.${asset.type}`, `Asset manquant: ${asset.label}.`));
        return;
      }
      if (!asset.url.startsWith("data:") && !/^https?:\/\//i.test(asset.url)) {
        issues.push(issue("error", `asset.${asset.type}.relative`, `Asset non absolu: ${asset.label}.`, { url: asset.url }));
      }
    });

    if (pageInfo) {
      if (!Number.isFinite(Number(pageInfo.bodyTextLength)) || Number(pageInfo.bodyTextLength) <= 0) {
        issues.push(issue("error", "chromium.blank", "Chromium a rendu une page blanche."));
      }
      if (!Number.isFinite(Number(pageInfo.pageCountHint)) || Number(pageInfo.pageCountHint) <= 0) {
        issues.push(issue("warning", "chromium.page_hint", "Le HTML ne contient aucun conteneur de page detecte."));
      }
    }

    if (pdfBuffer) {
      if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length === 0) {
        issues.push(issue("error", "pdf.empty", "Le buffer PDF est vide."));
      } else if (pdfBuffer.length < 1024) {
        issues.push(issue("warning", "pdf.small", "Le PDF genere est anormalement petit."));
      }
    }

    return {
      ok: issues.every((entry) => entry.level !== "error"),
      issues,
      errors: issues.filter((entry) => entry.level === "error"),
      warnings: issues.filter((entry) => entry.level === "warning"),
      assets
    };
  }

  async writeDebugBundle({ payload = {}, viewModel = {}, html = "", screenshotBuffer = null, pdfBuffer = null, diagnostics = null, error = null } = {}) {
    await ensureDebugDir(this.debugDir);

    const tracePayload = payload?.trace || viewModel?.pdfTrace || { traceId: payload?.traceId || viewModel?.traceId || "" };
    const renderedSections = buildRenderedSections(html);
    const panelLayoutSectionHtml = extractSectionHtml(html, "panel_layout");
    const financialAnalysisSectionHtml = extractSectionHtml(html, "financial_analysis");

    const files = [
      fs.writeFile(path.join(this.debugDir, "payload.json"), JSON.stringify(payload, null, 2), "utf8"),
      fs.writeFile(path.join(this.debugDir, "viewmodel.json"), JSON.stringify(viewModel, null, 2), "utf8"),
      fs.writeFile(path.join(this.debugDir, "trace.json"), JSON.stringify(tracePayload, null, 2), "utf8"),
      fs.writeFile(path.join(this.debugDir, "rendered_sections.json"), JSON.stringify(renderedSections, null, 2), "utf8"),
      fs.writeFile(path.join(this.debugDir, "panel_layout_section.html"), panelLayoutSectionHtml, "utf8"),
      fs.writeFile(path.join(this.debugDir, "financial_analysis_section.html"), financialAnalysisSectionHtml, "utf8"),
      fs.writeFile(path.join(this.debugDir, "html.html"), String(html || ""), "utf8"),
      fs.writeFile(path.join(this.debugDir, "chromium.png"), screenshotBuffer || Buffer.alloc(0)),
      fs.writeFile(path.join(this.debugDir, "pdf.pdf"), pdfBuffer || Buffer.alloc(0)),
      fs.writeFile(
        path.join(this.debugDir, "log.txt"),
        [
          diagnostics ? JSON.stringify(diagnostics, null, 2) : "{}",
          stringifyError(error)
        ].filter(Boolean).join("\n\n"),
        "utf8"
      )
    ];

    await Promise.all(files);
    return this.debugDir;
  }
}