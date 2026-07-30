import { PdfReportThemeV1, formatDateFrV1 } from "./PdfReportThemeV1.js?cb=20260730-pdf-template-v110";
import { SCTDPdfDocument } from "./template/SCTDPdfDocument.js?cb=20260730-pdf-template-v110";
import { SCTDPdfLayoutEngine } from "./template/SCTDPdfLayoutEngine.js?cb=20260730-pdf-template-v110";
import { SCTD_PDF_TEMPLATE_VERSION } from "./template/SCTDPdfTokens.js?cb=20260730-pdf-template-v110";
import {
  createPdfLayoutCursorV1,
  addPageHeaderV1,
  addPageFooterV1,
  renderPdfCoverV1,
  renderPdfProjectSummaryV1,
  renderPdfLayoutSectionV1,
  renderPdfProductionSectionV1,
  renderPdfFinanceSectionV1,
  renderPdfQuotationSectionV1,
  renderPdfElectricalDiagramSectionV1,
  renderPdfEquipmentSectionV1,
  renderPdfWarrantiesSectionV1,
  renderPdfTermsSectionV1,
  renderPdfAnnexesSectionV1
} from "./PdfReportSectionsV1.js?cb=20260730-pdf-template-v110";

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
    { key: "cover", enabled: reportOptions.cover, orientation: "portrait", title: "Page de garde", minHeight: 120, forceNewPage: true, render: renderPdfCoverV1 },
    { key: "projectSummary", enabled: reportOptions.projectSummary, orientation: "portrait", title: "Synthese du projet", minHeight: 130, forceNewPage: true, render: renderPdfProjectSummaryV1 },
    { key: "layout", enabled: reportOptions.layout, orientation: "landscape", title: "Implantation photovoltaïque", minHeight: 120, forceNewPage: true, render: renderPdfLayoutSectionV1 },
    { key: "production", enabled: reportOptions.production, orientation: "portrait", title: "Etude de production", minHeight: 120, forceNewPage: true, render: renderPdfProductionSectionV1 },
    { key: "finance", enabled: reportOptions.finance, orientation: "portrait", title: "Analyse financière", minHeight: 120, forceNewPage: true, render: renderPdfFinanceSectionV1 },
    { key: "quotation", enabled: reportOptions.quotation, orientation: "portrait", title: "Devis", minHeight: 90, forceNewPage: true, render: renderPdfQuotationSectionV1 },
    { key: "electricalDiagram", enabled: reportOptions.electricalDiagram, orientation: "landscape", title: "Schema unifilaire", minHeight: 120, forceNewPage: true, render: renderPdfElectricalDiagramSectionV1 },
    { key: "equipment", enabled: reportOptions.equipment, orientation: "portrait", title: "Materiels selectionnes", minHeight: 90, forceNewPage: true, render: renderPdfEquipmentSectionV1 },
    { key: "warranties", enabled: reportOptions.warranties, orientation: "portrait", title: "Garanties", minHeight: 55, forceNewPage: false, render: renderPdfWarrantiesSectionV1 },
    { key: "terms", enabled: reportOptions.terms, orientation: "portrait", title: "Conditions", minHeight: 55, forceNewPage: false, render: renderPdfTermsSectionV1 },
    { key: "annexes", enabled: reportOptions.annexes, orientation: "portrait", title: "Annexes", minHeight: 40, forceNewPage: false, render: renderPdfAnnexesSectionV1 }
  ];
}

function getCurrentOrientationV1(doc) {
  return doc.internal.pageSize.getWidth() > doc.internal.pageSize.getHeight() ? "landscape" : "portrait";
}

async function renderSectionV1(pdfContext, section, reportData, isFirstEnabledSection) {
  const { doc, layoutEngine } = pdfContext;
  const currentOrientation = getCurrentOrientationV1(doc);
  const sameOrientation = currentOrientation === section.orientation;

  const remainingHeight = pdfContext.layout.pageHeight - pdfContext.layout.marginBottom - pdfContext.layout.footerHeight - pdfContext.layout.y;
  const canRenderInline = !section.forceNewPage
    && !isFirstEnabledSection
    && sameOrientation
    && remainingHeight >= Number(section.minHeight || 0);

  const shouldStartNewPage = isFirstEnabledSection || !canRenderInline;

  if (shouldStartNewPage) {
    const headerMeta = {
      logoUrl: reportData.branding.logoUrl,
      reference: reportData.project.reference,
      clientName: reportData.client.fullName
    };

    if (isFirstEnabledSection) {
      await layoutEngine.startFirstPage({
        id: section.key,
        title: section.title,
        orientation: section.orientation,
        forceNewPage: true,
        includeHeader: section.key !== "cover"
      }, headerMeta);
    } else {
      layoutEngine.createPage({
        id: section.key,
        title: section.title,
        orientation: section.orientation,
        forceNewPage: true,
        includeHeader: section.key !== "cover"
      }, headerMeta);
    }

    pdfContext.layout = layoutEngine.getLayout();

    const isCover = section.key === "cover";
    if (!isCover) {
      await layoutEngine.applyHeader(section.title, true);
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
    doc.setPage(page);
    const layout = createPdfLayoutCursorV1(doc, PdfReportThemeV1);
    addPageFooterV1(doc, layout, {
      companyName: sanitizeTextV1(reportData.branding.companyName, "SCTD INDUSTRIES"),
      website: sanitizeTextV1(reportData.branding.website, "sctd.fr"),
      phone: sanitizeTextV1(reportData.branding.phone, "04 84 80 01 28"),
      email: sanitizeTextV1(reportData.branding.email, "sctd.pro@gmail.com"),
      address: sanitizeTextV1(reportData.branding.address, "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny"),
      reference: sanitizeTextV1(reportData.project.reference),
      date: formatDateFrV1(reportData.generatedAt),
      templateVersion: sanitizeTextV1(reportData.template?.version, SCTD_PDF_TEMPLATE_VERSION)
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
    layoutEngine: new SCTDPdfLayoutEngine(doc, theme, createPdfLayoutCursorV1, () => {}, addPageHeaderV1),
    templateVersion: SCTD_PDF_TEMPLATE_VERSION,
    warnings: []
  };
  pdfContext.layout.doc = doc;
  pdfContext.layoutEngine.getLayout().doc = doc;

  const sections = buildSectionPlanV1(reportData.reportOptions || {});
  const enabledSections = sections.filter((section) => section.enabled);

  const pdfDocument = new SCTDPdfDocument(doc, {
    title: `SCTD Etude Photovoltaique - ${sanitizeTextV1(reportData?.project?.reference, "SCTD")}`,
    subject: "Etude, devis et synthese photovoltaique",
    author: sanitizeTextV1(reportData?.branding?.companyName, "SCTD INDUSTRIES"),
    creator: "SCTD Solar Study Pro",
    keywords: "SCTD, photovoltaïque, etude, devis",
    templateVersion: SCTD_PDF_TEMPLATE_VERSION
  });
  enabledSections.forEach((section) => {
    pdfDocument.registerPage({
      id: section.key,
      title: section.title,
      orientation: section.orientation,
      minHeight: section.minHeight,
      forceNewPage: section.forceNewPage,
      includeHeader: section.key !== "cover",
      includeFooter: true
    });
  });
  pdfDocument.applyMetadata();

  for (let index = 0; index < enabledSections.length; index += 1) {
    const section = enabledSections[index];
    await renderSectionV1(pdfContext, section, reportData, index === 0);
  }

  const pageCount = addFootersAndPaginationV1(doc, reportData);

  return {
    doc,
    pageCount,
    templateVersion: SCTD_PDF_TEMPLATE_VERSION,
    sectionsIncluded: enabledSections.map((section) => section.key),
    generatedAt: new Date().toISOString()
  };
}
