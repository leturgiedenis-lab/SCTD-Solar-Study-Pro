import { createSctdPdfApiClient } from "../pdf-html/SctdPdfApiClient.js?cb=20260805-pdf-root-fix-v1";
import { getSctdPdfModuleRegistry } from "../pdf-html/SctdPdfModuleRegistry.js?cb=20260820-storage-quote-v1";
import { buildSctdPdfManifestFromRegistry } from "../pdf-html/SctdPdfManifest.js?cb=20260820-storage-quote-v1";
import {
  reportOptionsToExportSelection,
  buildFinalExportPages,
  canonicalPageToModuleId,
  moduleIdToCanonicalPage,
  getPanelLayoutAvailability,
  isFinancialAnalysisAvailable
} from "../pdf/ExportSelectionV1.js?cb=20260820-storage-quote-v1";
import { buildProjectViewModel } from "./PdfContext.js?cb=20260820-storage-quote-v1";
import { runPdfDiagnostics } from "./PdfDiagnostics.js";

function normalizeOutput(output) {
  if (output === "html") {
    return "html";
  }
  return "pdf";
}

function buildDroppedSelectedPages(exportPlan = {}, finalExportPages = [], excludedPages = [], availability = {}, moduleFlags = {}) {
  const finalSet = new Set(Array.isArray(finalExportPages) ? finalExportPages : []);
  return (Array.isArray(exportPlan?.selectedPages) ? exportPlan.selectedPages : [])
    .filter((page) => !finalSet.has(page))
    .map((page) => {
      const excluded = (Array.isArray(excludedPages) ? excludedPages : []).find((item) => item?.key === page) || null;
      const moduleId = canonicalPageToModuleId(page);
      return {
        page,
        reason: excluded?.reasonCode || "PAGE_NOT_RENDERED",
        functionName: excluded?.reasonCode === "VIEWMODEL_MODULE_UNAVAILABLE"
          ? "buildProjectViewModel"
          : "buildFinalExportModules",
        availability: availability?.[page] || null,
        dataMissing: moduleId && moduleFlags[moduleId] === false ? [moduleId] : []
      };
    });
}

const SECTION_TITLES = Object.freeze({
  cover: "Page de garde",
  summary: "Synthese du projet",
  panel_layout: "Calepinage",
  production: "Etude de production",
  consumption: "Consommation et autoconsommation",
  electricalDiagram: "Schema unifilaire",
  financial_analysis: "Analyse financiere",
  quote: "Devis",
  storage_quote: "Devis batterie",
  terms: "Conditions generales",
  withdrawal: "Bordereau de retractation"
});

function isSectionRequired(sectionId, selection = {}) {
  const selectedQuote = selection?.quote === true;
  if (sectionId === "cover" || sectionId === "summary") {
    return true;
  }
  if (sectionId === "quote" && selectedQuote) {
    return true;
  }
  return false;
}

function buildStrictSelectionDiagnostics(exportResolution = {}) {
  const selection = exportResolution?.selection || {};
  const selectedSet = new Set(Array.isArray(exportResolution?.exportPlan?.selectedPages) ? exportResolution.exportPlan.selectedPages : []);
  const finalSet = new Set(Array.isArray(exportResolution?.finalExportPages) ? exportResolution.finalExportPages : []);
  const excludedByKey = new Map(
    (Array.isArray(exportResolution?.excludedPages) ? exportResolution.excludedPages : []).map((entry) => [String(entry?.key || ""), entry])
  );
  const droppedByKey = new Map(
    (Array.isArray(exportResolution?.droppedSelectedPages) ? exportResolution.droppedSelectedPages : []).map((entry) => [String(entry?.page || ""), entry])
  );

  const sectionIds = [
    "cover",
    "summary",
    "panel_layout",
    "production",
    "consumption",
    "electricalDiagram",
    "financial_analysis",
    "quote",
    "storage_quote",
    "terms",
    "withdrawal"
  ];

  return sectionIds.map((sectionId) => {
    const selected = selectedSet.has(sectionId);
    const required = isSectionRequired(sectionId, selection);
    const availability = exportResolution?.availability?.[sectionId] || { available: true, reasonCode: null };
    const available = availability?.available === true;
    const excluded = excludedByKey.get(sectionId) || null;
    const dropped = droppedByKey.get(sectionId) || null;
    const included = finalSet.has(sectionId);
    let validationStatus = "excluded";
    if (included) {
      validationStatus = "included";
    } else if (selected && !available) {
      validationStatus = "selected_unavailable";
    } else if (selected && available && dropped) {
      validationStatus = "selected_dropped";
    } else if (selected) {
      validationStatus = "selected_pending";
    } else if (available) {
      validationStatus = "available_not_selected";
    }

    const reasonExcluded = excluded?.reasonCode || dropped?.reason || (!selected ? "PAGE_NOT_SELECTED" : "");
    return {
      sectionId,
      title: SECTION_TITLES[sectionId] || sectionId,
      selected,
      required,
      available,
      reasonIncluded: included ? "SELECTED_AND_AVAILABLE" : "",
      reasonExcluded,
      validationStatus,
      blockingReason: required && selected && !included ? (reasonExcluded || "STRICT_SELECTION_REQUIRED_SECTION_MISSING") : ""
    };
  });
}

function buildFinalExportModules(manifest = {}, projectContext = {}, viewModel = {}) {
  const ordered = Array.isArray(manifest?.modules) ? manifest.modules : [];
  const moduleFlags = viewModel?.modules && typeof viewModel.modules === "object" ? viewModel.modules : {};
  const selection = reportOptionsToExportSelection(projectContext?.requestedModules || {});
  const availability = {
    panel_layout: getPanelLayoutAvailability(projectContext),
    financial_analysis: isFinancialAnalysisAvailable(projectContext)
  };
  const exportPlan = buildFinalExportPages(selection, availability);

  const selectedPagesSet = new Set(Array.isArray(exportPlan.selectedPages) ? exportPlan.selectedPages : []);
  const selectedCanonical = new Set(exportPlan.finalExportPages || []);
  const excludedPages = [...(exportPlan.excludedPages || [])];
  const finalExportModules = [];
  const finalExportPages = [];

  ordered.forEach((moduleId) => {
    const canonical = moduleIdToCanonicalPage(moduleId);
    if (canonical) {
      if (!selectedPagesSet.has(canonical)) {
        excludedPages.push({
          key: canonical,
          reasonCode: "PAGE_NOT_SELECTED"
        });
        return;
      }
      if (!selectedCanonical.has(canonical)) {
        return;
      }
      if (moduleFlags[moduleId] === false) {
        excludedPages.push({
          key: canonical,
          reasonCode: "VIEWMODEL_MODULE_UNAVAILABLE"
        });
        return;
      }
      finalExportModules.push(moduleId);
      finalExportPages.push(canonical);
      if (canonical === "quote") {
        if (selectedCanonical.has("terms")) {
          finalExportPages.push("terms");
        }
        if (selectedCanonical.has("withdrawal")) {
          finalExportPages.push("withdrawal");
        }
      }
      return;
    }

    if (moduleFlags[moduleId] !== false) {
      finalExportModules.push(moduleId);
    }
  });

  const sectionDiagnostics = buildStrictSelectionDiagnostics({
    selection,
    availability,
    exportPlan,
    excludedPages,
    finalExportPages,
    droppedSelectedPages: buildDroppedSelectedPages(exportPlan, finalExportPages, excludedPages, availability, moduleFlags)
  });

  const requiredBlockingSections = sectionDiagnostics.filter((section) => section.blockingReason);
  const blockingSection = requiredBlockingSections[0] || null;

  return {
    selection,
    availability,
    exportPlan,
    excludedPages,
    finalExportModules,
    finalExportPages,
    droppedSelectedPages: buildDroppedSelectedPages(exportPlan, finalExportPages, excludedPages, availability, moduleFlags),
    sectionDiagnostics,
    requiredBlockingSections,
    blockingSection
  };
}

export function createPdfRenderer(options = {}) {
  const apiClient = options.apiClient || createSctdPdfApiClient();

  function prepare({ projectContext = {}, documentType = "full-report", documentTitle = "Etude photovoltaique personnalisee", registry = null, debug = false } = {}) {
    const normalizedRegistry = Array.isArray(registry) && registry.length > 0 ? registry : getSctdPdfModuleRegistry();
    const manifest = buildSctdPdfManifestFromRegistry(normalizedRegistry, documentTitle);
    const viewModel = buildProjectViewModel(projectContext, { documentType, documentTitle });
    const exportResolution = buildFinalExportModules(manifest, projectContext, viewModel);
    const finalExportPages = exportResolution.finalExportModules;
    const diagnostics = runPdfDiagnostics(projectContext, viewModel);

    diagnostics.exportSelection = {
      selection: exportResolution.selection,
      availability: exportResolution.availability,
      selectedPages: exportResolution.exportPlan.selectedPages,
      availablePages: exportResolution.exportPlan.availablePages,
      excludedPages: exportResolution.excludedPages,
      finalExportPages: exportResolution.finalExportPages,
      droppedSelectedPages: exportResolution.droppedSelectedPages,
      sectionDiagnostics: exportResolution.sectionDiagnostics
    };

    if (Array.isArray(exportResolution.sectionDiagnostics) && exportResolution.sectionDiagnostics.length > 0) {
      console.warn("[PDF STRICT SELECTION] section diagnostics", exportResolution.sectionDiagnostics);
    }

    if (exportResolution.blockingSection) {
      const section = exportResolution.blockingSection;
      const panelLayoutDropped = exportResolution.droppedSelectedPages.find((item) => item.page === "panel_layout");
      const panelLayoutWithoutImage = panelLayoutDropped
        && ["VIEWMODEL_MODULE_UNAVAILABLE", "PANEL_LAYOUT_CAPTURE_MISSING", "PANEL_LAYOUT_CAPTURE_EMPTY"].includes(panelLayoutDropped.reason);
      const error = new Error(
        panelLayoutWithoutImage
          ? "PANEL_LAYOUT_IMAGE_REQUIRED"
          : `STRICT_SELECTION_BLOCKED: section=${section.sectionId} reason=${section.blockingReason || "STRICT_SELECTION_REQUIRED_SECTION_MISSING"}`
      );
      error.details = {
        code: panelLayoutWithoutImage ? "PANEL_LAYOUT_IMAGE_REQUIRED" : "STRICT_SELECTION_BLOCKED",
        userMessage: panelLayoutWithoutImage
          ? "La capture du calepinage n'est pas disponible. Elle va être régénérée automatiquement."
          : "",
        traceId: String(projectContext?.pdfTrace?.traceId || projectContext?.traceId || "").trim(),
        blockingSection: section.sectionId,
        blockingReason: section.blockingReason || "STRICT_SELECTION_REQUIRED_SECTION_MISSING",
        sectionDiagnostics: exportResolution.sectionDiagnostics,
        droppedSelectedPages: exportResolution.droppedSelectedPages,
        excludedPages: exportResolution.excludedPages
      };
      throw error;
    }

    if (!diagnostics.ok) {
      const error = new Error(diagnostics.errors.map((item) => item.message).join("\n") || "Diagnostic PDF invalide");
      error.diagnostics = diagnostics;
      throw error;
    }

    return {
      manifest,
      viewModel,
      diagnostics,
      payload: {
        documentType,
        modules: finalExportPages,
        finalExportPages: exportResolution.finalExportPages,
        data: viewModel,
        manifest,
        traceId: String(projectContext?.pdfTrace?.traceId || projectContext?.traceId || "").trim(),
        trace: projectContext?.pdfTrace || null,
        debug,
        documentType
      }
    };
  }

  return {
    async getHealth() {
      return apiClient.getHealth();
    },
    prepare,
    async renderHtml(params = {}) {
      const prepared = prepare(params);
      const response = await apiClient.generate({
        ...prepared.payload,
        output: "html"
      });

      return {
        ...prepared,
        html: response.html || "",
        pdfBlob: null,
        filename: response.filename || "",
        serverDiagnostics: response.diagnostics || null
      };
    },
    async generatePdf(params = {}) {
      const prepared = prepare(params);
      const response = await apiClient.generate({
        ...prepared.payload,
        output: "pdf"
      });

      return {
        ...prepared,
        html: "",
        pdfBlob: response.blob || null,
        filename: response.filename || "",
        serverDiagnostics: response.diagnostics || null
      };
    },
    async render({ projectContext = {}, documentType = "full-report", documentTitle = "Etude photovoltaique personnalisee", registry = null, output = "pdf", debug = false } = {}) {
      if (normalizeOutput(output) === "html") {
        return this.renderHtml({ projectContext, documentType, documentTitle, registry, debug });
      }
      return this.generatePdf({ projectContext, documentType, documentTitle, registry, debug });
    }
  };
}