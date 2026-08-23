import { PdfReportThemeV1, formatDateFrV1 } from "./PdfReportThemeV1.js?cb=20260730-pdf-rebuild-v112-hotfix1";
import { hasRenderableContent } from "./document/SCTDPdfModuleDataRules.js";
import {
  createPdfLayoutCursorV1,
  addPageHeaderV1,
  addPageFooterV1,
  renderPdfCoverV1,
  renderPdfCompanyPresentationSectionV1,
  renderPdfProjectSummaryV1,
  renderPdfLayoutSectionV1,
  renderPdfProductionSectionV1,
  renderPdfElectricalDiagramSectionV1,
  renderPdfFinanceSectionV1,
  renderPdfQuotationSectionV1,
  renderPdfResourcesSectionV1,
  renderPdfEquipmentSectionV1,
  renderPdfAnnexesSectionV1
} from "./PdfReportSectionsV1.js?cb=20260730-pdf-rebuild-v112-hotfix1";

function getJsPdfCtorV1() {
  const ctor =
    window?.jspdf?.jsPDF
    || window?.jsPDF
    || window?.jspdf?.default?.jsPDF
    || window?.jspdf?.default;
  if (!ctor) {
    throw new Error("jsPDF indisponible. Verifiez le chargement de la librairie.");
  }
  return ctor;
}

function sanitizeTextV1(value, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function buildSectionPlanV1(reportOptions) {
  return [
    { key: "companyPresentation", enabled: reportOptions.companyPresentation, orientation: "portrait", title: "Présentation société", minHeight: 120, forceNewPage: true, render: renderPdfCompanyPresentationSectionV1 },
    { key: "projectSummary", enabled: reportOptions.projectSummary, orientation: "portrait", title: "Synthese du projet", minHeight: 120, forceNewPage: true, render: renderPdfProjectSummaryV1 },
    { key: "layout", enabled: reportOptions.layout, orientation: "landscape", title: "Calepinage", minHeight: 120, forceNewPage: true, render: renderPdfLayoutSectionV1 },
    { key: "production", enabled: reportOptions.production, orientation: "portrait", title: "Production photovoltaïque", minHeight: 120, forceNewPage: true, render: renderPdfProductionSectionV1 },
    { key: "electricalDiagram", enabled: reportOptions.electricalDiagram, orientation: "portrait", title: "Schéma unifilaire", minHeight: 110, forceNewPage: true, render: renderPdfElectricalDiagramSectionV1 },
    { key: "equipment", enabled: reportOptions.equipment, orientation: "portrait", title: "Matériels sélectionnés", minHeight: 90, forceNewPage: true, render: renderPdfEquipmentSectionV1 },
    { key: "finance", enabled: reportOptions.finance, orientation: "portrait", title: "Analyse financière", minHeight: 120, forceNewPage: true, render: renderPdfFinanceSectionV1 },
    { key: "quotation", enabled: reportOptions.quotation, orientation: "portrait", title: "Devis complet", minHeight: 120, forceNewPage: true, render: renderPdfQuotationSectionV1 },
    { key: "resources", enabled: reportOptions.annexes, orientation: "portrait", title: "Ressources et documents utiles", minHeight: 80, forceNewPage: true, render: renderPdfResourcesSectionV1 },
    { key: "annexes", enabled: reportOptions.annexes, orientation: "portrait", title: "Annexes techniques", minHeight: 40, forceNewPage: true, render: renderPdfAnnexesSectionV1 }
  ];
}

function sectionHasRenderableContentV1(sectionKey, reportData) {
  const moduleIdBySection = {
    companyPresentation: "company-presentation",
    projectSummary: "project-summary",
    layout: "layout-presentation",
    production: "production",
    electricalDiagram: "electrical-diagram",
    equipment: "equipment",
    finance: "finance",
    quotation: "quote",
    resources: "resources",
    annexes: "annexes"
  };

  return hasRenderableContent(moduleIdBySection[sectionKey], reportData);
}

function getCurrentOrientationV1(doc) {
  return doc.internal.pageSize.getWidth() > doc.internal.pageSize.getHeight() ? "landscape" : "portrait";
}

async function renderSectionV1(pdfContext, section, reportData, isFirstEnabledSection) {
  const { doc } = pdfContext;
  const currentOrientation = getCurrentOrientationV1(doc);
  const sameOrientation = currentOrientation === section.orientation;

  const remainingHeight = pdfContext.layout.pageHeight - pdfContext.layout.marginBottom - pdfContext.layout.footerHeight - pdfContext.layout.y;
  const canRenderInline = !section.forceNewPage
    && !isFirstEnabledSection
    && sameOrientation
    && remainingHeight >= Number(section.minHeight || 0);

  const shouldStartNewPage = isFirstEnabledSection || !canRenderInline;

  if (shouldStartNewPage) {
    if (isFirstEnabledSection) {
      if (section.orientation === "landscape") {
        doc.addPage("a4", "landscape");
        doc.deletePage(1);
        doc.setPage(1);
      }
    } else {
      doc.addPage("a4", section.orientation === "landscape" ? "landscape" : "portrait");
    }

    pdfContext.layout = createPdfLayoutCursorV1(doc, PdfReportThemeV1);
    pdfContext.layout.doc = doc;
    pdfContext.layout.headerMeta = {
      logoUrl: reportData.branding.logoUrl,
      reference: reportData.project.reference,
      clientName: reportData.client.fullName
    };

    const skipStandardHeader = isFirstEnabledSection && section.key === "companyPresentation";
    if (!skipStandardHeader) {
      await addPageHeaderV1(doc, pdfContext.layout, section.title, {
        ...pdfContext.layout.headerMeta
      });
    }
  } else {
    pdfContext.layout.headerMeta = {
      logoUrl: reportData.branding.logoUrl,
      reference: reportData.project.reference,
      clientName: reportData.client.fullName
    };
  }

  await section.render(pdfContext, reportData);
}

function addFootersAndPaginationV1(doc, reportData) {
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    if (page === 1 && reportData.reportOptions?.companyPresentation === true) {
      continue;
    }
    doc.setPage(page);
    const layout = createPdfLayoutCursorV1(doc, PdfReportThemeV1);
    addPageFooterV1(doc, layout, {
      companyName: sanitizeTextV1(reportData.branding.companyName, "SCTD INDUSTRIES"),
      website: sanitizeTextV1(reportData.branding.website, "sctd.fr"),
      phone: sanitizeTextV1(reportData.branding.phone, "04 84 80 01 28"),
      email: sanitizeTextV1(reportData.branding.email, "sctd.pro@gmail.com"),
      address: sanitizeTextV1(reportData.branding.address, "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny"),
      reference: sanitizeTextV1(reportData.project.reference),
      date: formatDateFrV1(reportData.generatedAt)
    }, {
      page,
      pageCount
    });
  }

  return pageCount;
}

export async function generatePdfReportDocumentV1(reportData, options = {}) {
  const jsPDF = getJsPdfCtorV1();
  const theme = options.theme || PdfReportThemeV1;
  const doc = new jsPDF({
    orientation: theme.page.orientation,
    unit: "mm",
    format: theme.page.format,
    compress: true
  });

  const pdfContext = {
    doc,
    theme,
    layout: createPdfLayoutCursorV1(doc, theme),
    warnings: []
  };
  pdfContext.layout.doc = doc;

  const sections = buildSectionPlanV1(reportData.reportOptions || {});
  const enabledSections = sections.filter((section) => section.enabled && sectionHasRenderableContentV1(section.key, reportData));

  for (let index = 0; index < enabledSections.length; index += 1) {
    const section = enabledSections[index];
    await renderSectionV1(pdfContext, section, reportData, index === 0);
  }

  const pageCount = addFootersAndPaginationV1(doc, reportData);

  return {
    doc,
    pageCount,
    sectionsIncluded: enabledSections.map((section) => section.key),
    generatedAt: new Date().toISOString()
  };
}
