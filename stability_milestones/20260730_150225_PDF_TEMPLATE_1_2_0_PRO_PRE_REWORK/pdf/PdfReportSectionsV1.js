import { PdfReportThemeV1, formatCurrencyFrV1, formatDateFrV1, formatNumberFrV1, formatPercentFrV1 } from "./PdfReportThemeV1.js?cb=20260730-pdf-template-v110";
import { drawSctdPdfHeaderV1 } from "./template/SCTDPdfHeader.js?cb=20260730-pdf-template-v110";
import { drawSctdPdfFooterV1 } from "./template/SCTDPdfFooter.js?cb=20260730-pdf-template-v110";
import { drawSctdPdfSectionTitleV1 } from "./template/SCTDPdfSection.js?cb=20260730-pdf-template-v110";
import { drawSctdPdfInfoCardV1 } from "./template/SCTDPdfInfoCard.js?cb=20260730-pdf-template-v110";
import { drawSctdPdfMetricCardV1 } from "./template/SCTDPdfMetricCard.js?cb=20260730-pdf-template-v110";
import { drawSctdPdfImageContainV1 } from "./template/SCTDPdfImage.js?cb=20260730-pdf-template-v110";
import { drawSctdPdfTableV1 } from "./template/SCTDPdfTable.js?cb=20260730-pdf-template-v110";
import { SCTD_PDF_TOKENS } from "./template/SCTDPdfTokens.js?cb=20260730-pdf-template-v110";
import { formatEnergyKwh, formatPowerKwc, formatYears } from "./template/SCTDPdfFormatters.js?cb=20260730-pdf-template-v110";

const TOKENS = SCTD_PDF_TOKENS;
const PDF_TEXT = {
  CLIENT_UNKNOWN: TOKENS.fallback.notProvided,
  ADDRESS_UNKNOWN: "Adresse non renseignee",
  EMAIL_UNKNOWN: "Email non renseigne",
  PHONE_UNKNOWN: "Telephone non renseigne",
  TO_COMPUTE: TOKENS.fallback.toCompute,
  NO_PANEL: TOKENS.fallback.noPanel,
  WITHOUT_BATTERY: TOKENS.fallback.withoutBattery,
  IMG_MISSING: "Image d'implantation non disponible",
  DIAGRAM_MISSING: "Schema unifilaire indisponible - information a completer"
};

export function createPdfLayoutCursorV1(doc, theme = PdfReportThemeV1) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  return {
    x: theme.page.marginLeft,
    y: theme.page.marginTop,
    marginTop: theme.page.marginTop,
    marginRight: theme.page.marginRight,
    marginBottom: theme.page.marginBottom,
    marginLeft: theme.page.marginLeft,
    contentWidth: pageWidth - theme.page.marginLeft - theme.page.marginRight,
    contentHeight: pageHeight - theme.page.marginTop - theme.page.marginBottom,
    pageWidth,
    pageHeight,
    headerHeight: theme.page.headerHeight,
    footerHeight: theme.page.footerHeight,
    headerMeta: {}
  };
}

export function resetPdfLayoutCursorV1(layout) {
  layout.pageWidth = layout.doc.internal.pageSize.getWidth();
  layout.pageHeight = layout.doc.internal.pageSize.getHeight();
  layout.contentWidth = layout.pageWidth - layout.marginLeft - layout.marginRight;
  layout.contentHeight = layout.pageHeight - layout.marginTop - layout.marginBottom;
  layout.x = layout.marginLeft;
  layout.y = layout.marginTop;
}

export function addPdfPageV1(doc, orientation = "portrait") {
  doc.addPage("a4", orientation === "landscape" ? "landscape" : "portrait");
}

export function ensurePdfSpaceV1(doc, layout, requiredHeight, options = {}) {
  const footerLimit = layout.pageHeight - layout.marginBottom - layout.footerHeight;
  if (layout.y + requiredHeight > footerLimit) {
    addPdfPageV1(doc, options.orientation || "portrait");
    layout.doc = doc;
    resetPdfLayoutCursorV1(layout);
    if (options.sectionTitle) {
      addPageHeaderV1(doc, layout, options.sectionTitle, options.meta || layout.headerMeta || {});
    }
    return true;
  }
  return false;
}

export function addPageBreakIfNeededV1(doc, layout, requiredHeight, options = {}) {
  return ensurePdfSpaceV1(doc, layout, requiredHeight, options);
}

function line(doc, x1, y1, x2, y2, color = PdfReportThemeV1.colors.border) {
  doc.setDrawColor(color);
  doc.line(x1, y1, x2, y2);
}

function sanitizePdfTextValueV1(value, fallback = "") {
  const raw = String(value ?? fallback ?? "");
  const normalized = raw
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) {
    return String(fallback ?? "");
  }
  return normalized;
}

function text(doc, value, x, y, options = {}) {
  const size = options.size ?? PdfReportThemeV1.typography.body;
  const color = options.color ?? PdfReportThemeV1.colors.text;
  const style = options.style || "normal";
  const fontFamily = options.fontFamily || PdfReportThemeV1.typography.fontFamily || "helvetica";
  doc.setFont(fontFamily, style);
  doc.setFontSize(size);
  doc.setTextColor(color);
  doc.setLineHeightFactor(options.lineHeightFactor || 1.15);
  doc.text(sanitizePdfTextValueV1(value), x, y, options.textOptions || {});
}

function wrapText(doc, value, width) {
  return doc.splitTextToSize(sanitizePdfTextValueV1(value), width);
}

export async function addImageContainV1(doc, imageData, x, y, maxWidth, maxHeight) {
  return drawSctdPdfImageContainV1(doc, imageData, x, y, maxWidth, maxHeight);
}

export const addPdfImageContainV1 = addImageContainV1;

export async function addPageHeaderV1(doc, layout, sectionTitle, meta = {}) {
  return drawSctdPdfHeaderV1({
    doc,
    layout,
    theme: PdfReportThemeV1,
    sectionTitle,
    meta,
    text,
    line,
    addImageContain: addImageContainV1
  });
}

export function addPageFooterV1(doc, layout, meta = {}, pagination = {}) {
  drawSctdPdfFooterV1({
    doc,
    layout,
    theme: PdfReportThemeV1,
    meta: {
      ...meta,
      documentType: "Etude photovoltaique"
    },
    pagination,
    text,
    line
  });
}

export function addSectionTitleV1(doc, layout, title) {
  return drawSctdPdfSectionTitleV1({
    doc,
    layout,
    theme: PdfReportThemeV1,
    title,
    text,
    ensureSpace: ensurePdfSpaceV1
  });
}

export function addInfoCardV1(doc, x, y, width, cardData = {}) {
  return drawSctdPdfInfoCardV1(doc, x, y, width, cardData, PdfReportThemeV1, text);
}

export function addMetricCardV1(doc, x, y, width, metric) {
  return drawSctdPdfMetricCardV1(doc, metric, x, y, width, PdfReportThemeV1, text);
}

function addSummaryCardV1(doc, x, y, width, height, item = {}) {
  const label = String(item?.label || "-").trim() || "-";
  const value = String(item?.value || "-").trim() || "-";
  const isLong = value.length > 26;
  const valueSize = isLong ? 9.5 : 12.5;

  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.setFillColor(TOKENS.colors.surface);
  doc.roundedRect(x, y, width, height, 3, 3, "FD");

  text(doc, label, x + 4, y + 6.2, {
    size: 7.5,
    style: "normal",
    color: TOKENS.colors.muted
  });

  const valueLines = wrapText(doc, value, width - 8);
  text(doc, valueLines, x + 4, y + 11.5, {
    size: valueSize,
    style: "bold",
    color: TOKENS.colors.primary
  });
}

function addSummaryGridV1(doc, layout, items = []) {
  const gap = 5;
  const colCount = 4;
  const cardHeight = 28;
  const colWidth = (layout.contentWidth - (gap * (colCount - 1))) / colCount;
  ensurePdfSpaceV1(doc, layout, (cardHeight * 2) + gap + 2, { sectionTitle: "Synthese du projet" });

  items.forEach((item, index) => {
    const col = index % colCount;
    const row = Math.floor(index / colCount);
    const span = Number(item?.span || 1) === 2 ? 2 : 1;

    const x = layout.x + (col * (colWidth + gap));
    const y = layout.y + (row * (cardHeight + gap));
    const width = (colWidth * span) + (span > 1 ? gap : 0);

    addSummaryCardV1(doc, x, y, width, cardHeight, item);
  });

  layout.y += (cardHeight * 2) + gap + 2;
}

function addKeyValueInfoCardV1(doc, x, y, width, title, rows = []) {
  const labelWidth = Math.min(32, Math.max(26, width * 0.32));
  const lineHeight = 4.2;
  const headerHeight = 12;
  const bodyTop = y + headerHeight;
  const paddedWidth = width - 10;

  let rowCursorY = bodyTop + 3;
  rows.forEach((row) => {
    const valueLines = wrapText(doc, String(row?.value || "-"), paddedWidth - labelWidth - 3);
    rowCursorY += Math.max(1, valueLines.length) * lineHeight;
  });

  const cardHeight = Math.max(40, (rowCursorY - y) + 4);

  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.setFillColor(TOKENS.colors.background);
  doc.roundedRect(x, y, width, cardHeight, 3, 3, "FD");

  text(doc, title, x + 5, y + 6.5, { size: PdfReportThemeV1.typography.subsectionTitle, style: "bold", color: TOKENS.colors.primary });
  line(doc, x + 5, y + 9.2, x + width - 5, y + 9.2, TOKENS.colors.border);

  let currentY = bodyTop + 3;
  rows.forEach((row) => {
    const label = String(row?.label || "-");
    const value = String(row?.value || "-");
    const valueLines = wrapText(doc, value, paddedWidth - labelWidth - 3);

    text(doc, label, x + 5, currentY, { size: PdfReportThemeV1.typography.small, color: TOKENS.colors.muted });
    text(doc, valueLines, x + 5 + labelWidth + 3, currentY, {
      size: 8.5,
      style: "bold",
      color: TOKENS.colors.text
    });

    currentY += Math.max(1, valueLines.length) * lineHeight + 1;
  });

  return cardHeight;
}

function addInfoGridV1(doc, layout, leftTitle, leftRows, rightTitle, rightRows) {
  const gap = 7;
  const colWidth = (layout.contentWidth - gap) / 2;
  const startY = layout.y;
  ensurePdfSpaceV1(doc, layout, 68, { sectionTitle: "Synthese du projet" });

  const leftHeight = addKeyValueInfoCardV1(doc, layout.x, startY, colWidth, leftTitle, leftRows);
  const rightHeight = addKeyValueInfoCardV1(doc, layout.x + colWidth + gap, startY, colWidth, rightTitle, rightRows);
  layout.y = startY + Math.max(leftHeight, rightHeight) + 7;
}

function displayOrV1(value, fallback) {
  const textValue = String(value ?? "").trim();
  return textValue ? textValue : fallback;
}

export function addWarningBoxV1(doc, x, y, width, message) {
  const lines = wrapText(doc, message, width - 8);
  const h = Math.max(16, lines.length * 4.5 + 6);
  doc.setFillColor(TOKENS.colors.warningSurface);
  doc.setDrawColor(TOKENS.colors.warningBorder);
  doc.roundedRect(x, y, width, h, 2, 2, "FD");
  text(doc, "Avertissement", x + 3, y + 5.5, { size: 8, style: "bold", color: PdfReportThemeV1.colors.danger });
  lines.forEach((lineValue, index) => {
    text(doc, lineValue, x + 3, y + 10 + (index * 4.2), {
      size: 8,
      color: PdfReportThemeV1.colors.text,
      fontFamily: PdfReportThemeV1.typography.tableFontFamily
    });
  });
  return h;
}

export function addSignatureBoxV1(doc, x, y, width, title) {
  const h = 26;
  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.rect(x, y, width, h);
  text(doc, title, x + 3, y + 5, { size: 8, style: "bold" });
  line(doc, x + 2, y + h - 6, x + width - 2, y + h - 6, PdfReportThemeV1.colors.border);
  return h;
}

function drawSctdStampV1(doc, centerX, centerY, radius = 8.8) {
  const innerRadius = Math.max(4.6, radius - 1.35);
  doc.setDrawColor(TOKENS.colors.accent);
  doc.setLineWidth(0.45);
  doc.circle(centerX, centerY, radius, "S");
  doc.setLineWidth(0.22);
  doc.circle(centerX, centerY, innerRadius, "S");
  doc.setLineWidth(0.2);

  text(doc, "SCTD", centerX, centerY - 1.3, {
    size: 6.8,
    style: "bold",
    color: TOKENS.colors.accent,
    textOptions: { align: "center" }
  });
  text(doc, "INDUSTRIES", centerX, centerY + 1.9, {
    size: 4.9,
    style: "bold",
    color: TOKENS.colors.accent,
    textOptions: { align: "center" }
  });
}

function drawGenericCompanySignatureV1(doc, x, y, width, yBottom) {
  const signTopY = y + 9.5;
  text(doc, "SCTD INDUSTRIES", x, y + 3.8, {
    size: 7.2,
    style: "bold",
    color: TOKENS.colors.primary
  });
  text(doc, "Signature generique", x, y + 7.2, {
    size: 6.2,
    style: "italic",
    color: TOKENS.colors.muted
  });

  doc.setDrawColor(TOKENS.colors.primary);
  doc.setLineWidth(0.35);
  doc.line(x + 0.2, signTopY, x + Math.max(4.4, width * 0.20), signTopY + 1.4);
  doc.line(x + Math.max(4.4, width * 0.20), signTopY + 1.4, x + Math.max(7.8, width * 0.35), signTopY - 0.7);
  doc.line(x + Math.max(7.8, width * 0.35), signTopY - 0.7, x + Math.max(11, width * 0.52), signTopY + 2.1);
  doc.line(x + Math.max(11, width * 0.52), signTopY + 2.1, x + Math.max(14.5, width * 0.73), signTopY + 0.3);
  doc.line(x + Math.max(14.5, width * 0.73), signTopY + 0.3, x + Math.max(17.8, width * 0.92), signTopY + 1.2);
  doc.setLineWidth(0.2);

  text(doc, `Validation entreprise le ${formatDateFrV1(new Date())}`, x, yBottom, {
    size: 5.8,
    color: TOKENS.colors.muted
  });
}

function addCompanyStampAndSignatureV1(doc, x, y, width, height) {
  const usableTop = y + 6.2;
  const usableBottom = y + height - 1.3;
  const stampRadius = Math.min(8.8, Math.max(7.2, (height - 8) * 0.35));
  const stampCenterX = x + width - stampRadius - 3.7;
  const stampCenterY = y + (height * 0.52);

  drawGenericCompanySignatureV1(doc, x + 3, usableTop, width - ((stampRadius * 2) + 10), usableBottom);
  drawSctdStampV1(doc, stampCenterX, stampCenterY, stampRadius);
}

export function addTwoColumnLayoutV1(doc, layout, leftRenderer, rightRenderer, gap = 8) {
  const colWidth = (layout.contentWidth - gap) / 2;
  const startY = layout.y;

  const leftHeight = leftRenderer({ x: layout.x, y: startY, width: colWidth });
  const rightHeight = rightRenderer({ x: layout.x + colWidth + gap, y: startY, width: colWidth });

  const used = Math.max(leftHeight, rightHeight);
  layout.y = startY + used + PdfReportThemeV1.spacing.md;
  return used + PdfReportThemeV1.spacing.md;
}

export function addFourMetricGridV1(doc, layout, metrics = []) {
  const gap = 6;
  const cardWidth = (layout.contentWidth - (gap * 3)) / 4;
  const cardHeight = 20;
  ensurePdfSpaceV1(doc, layout, cardHeight + PdfReportThemeV1.spacing.md, { sectionTitle: "Synthese" });

  for (let i = 0; i < 4; i += 1) {
    const metric = metrics[i] || { label: "-", value: "-" };
    addMetricCardV1(doc, layout.x + i * (cardWidth + gap), layout.y, cardWidth, metric);
  }

  layout.y += cardHeight + PdfReportThemeV1.spacing.md;
  return cardHeight + PdfReportThemeV1.spacing.md;
}

export function addTableV1(doc, layout, tableConfig = {}) {
  const title = tableConfig.title || "";

  if (title) {
    addSectionTitleV1(doc, layout, title);
  }
  drawSctdPdfTableV1(doc, layout, tableConfig, {
    text,
    line,
    wrapText,
    ensureSpace: ensurePdfSpaceV1,
    theme: PdfReportThemeV1
  });
}

export async function renderPdfCoverV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const branding = reportData.branding;
  const client = reportData.client;
  const project = reportData.project;

  await addImageContainV1(doc, branding.logoUrl, layout.pageWidth / 2 - 27, layout.y + 8, 54, 22);
  text(doc, "ETUDE PHOTOVOLTAIQUE PERSONNALISEE", layout.pageWidth / 2, layout.y + 40, {
    size: PdfReportThemeV1.typography.title,
    style: "bold",
    color: TOKENS.colors.primary,
    textOptions: { align: "center" }
  });
  text(doc, "Dossier technique et commercial", layout.pageWidth / 2, layout.y + 47, {
    size: PdfReportThemeV1.typography.subsectionTitle,
    color: TOKENS.colors.muted,
    textOptions: { align: "center" }
  });

  const coverMetaHeight = addInfoCardV1(doc, layout.marginLeft, layout.y + 52, layout.contentWidth, {
    title: "Informations client et projet",
    lines: [
      `Client: ${displayOrV1(client.fullName, PDF_TEXT.CLIENT_UNKNOWN)}`,
      `Adresse: ${displayOrV1(client.fullAddress, PDF_TEXT.ADDRESS_UNKNOWN)}`,
      `Date: ${displayOrV1(project.date, PDF_TEXT.CLIENT_UNKNOWN)}`,
      `Reference: ${displayOrV1(project.reference, PDF_TEXT.CLIENT_UNKNOWN)}`,
      `Puissance etudiee: ${formatPowerKwc(project.installedPowerKwp, 2)}`
    ]
  });

  const imageY = layout.y + 52 + coverMetaHeight + 6;
  const imageHeight = 105;
  if (reportData.layout.studyImage) {
    await addImageContainV1(doc, reportData.layout.studyImage, layout.marginLeft, imageY, layout.contentWidth, imageHeight);
  } else {
    doc.setDrawColor(PdfReportThemeV1.colors.border);
    doc.rect(layout.marginLeft, imageY, layout.contentWidth, imageHeight);
    text(doc, PDF_TEXT.IMG_MISSING, layout.pageWidth / 2, imageY + 48, {
      size: 11,
      color: PdfReportThemeV1.colors.muted,
      textOptions: { align: "center" }
    });
  }

  text(doc, "SCTD INDUSTRIES", layout.pageWidth / 2, layout.pageHeight - 22, {
    size: PdfReportThemeV1.typography.subsectionTitle,
    style: "bold",
    color: TOKENS.colors.primary,
    textOptions: { align: "center" }
  });
  text(doc, `${branding.address} - ${branding.phone}`, layout.pageWidth / 2, layout.pageHeight - 16, {
    size: PdfReportThemeV1.typography.small,
    color: TOKENS.colors.muted,
    textOptions: { align: "center" }
  });

  layout.y = imageY + imageHeight + PdfReportThemeV1.spacing.md;
}

export async function renderPdfProjectSummaryV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Synthese du projet");

  const production = reportData.production;
  const finance = reportData.finance;
  const project = reportData.project;

  const summaryItems = [
    {
      label: "Puissance",
      value: Number(project.installedPowerKwp) > 0 ? formatPowerKwc(project.installedPowerKwp, 2) : PDF_TEXT.TO_COMPUTE
    },
    {
      label: "Nombre de panneaux",
      value: Number(project.panelCount) > 0 ? formatNumberFrV1(project.panelCount, 0) : PDF_TEXT.NO_PANEL
    },
    {
      label: "Production annuelle",
      value: Number(production.annualProductionKwh) > 0 ? formatEnergyKwh(production.annualProductionKwh, 0) : PDF_TEXT.TO_COMPUTE
    },
    {
      label: "Economies annuelles",
      value: Number(finance.annualSavingEuro) > 0 ? formatCurrencyFrV1(finance.annualSavingEuro) : PDF_TEXT.TO_COMPUTE
    },
    {
      label: "Autoconsommation",
      value: Number(production.autoconsumptionRatePercent) > 0 ? formatPercentFrV1(production.autoconsumptionRatePercent, 1) : PDF_TEXT.TO_COMPUTE
    },
    {
      label: "Retour sur investissement",
      value: Number(finance.simplePaybackYears) > 0 ? formatYears(finance.simplePaybackYears, 1) : PDF_TEXT.TO_COMPUTE
    },
    {
      label: "Type d'installation",
      value: displayOrV1(project.installationType, PDF_TEXT.CLIENT_UNKNOWN)
    },
    {
      label: "Batterie",
      value: displayOrV1(project.batteryLabel, PDF_TEXT.WITHOUT_BATTERY)
    }
  ];

  addSummaryGridV1(doc, layout, summaryItems);

  addInfoGridV1(
    doc,
    layout,
    "Client",
    [
      { label: "Nom", value: displayOrV1(reportData.client.fullName, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Telephone", value: displayOrV1(reportData.client.phone, PDF_TEXT.PHONE_UNKNOWN) },
      { label: "Email", value: displayOrV1(reportData.client.email, PDF_TEXT.EMAIL_UNKNOWN) },
      { label: "Adresse", value: displayOrV1(reportData.client.fullAddress, PDF_TEXT.ADDRESS_UNKNOWN) }
    ],
    "Projet",
    [
      { label: "Reference", value: displayOrV1(project.reference, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Date", value: displayOrV1(project.date, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Offre", value: displayOrV1(project.offerName, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Raccordement", value: displayOrV1(project.gridConnectionType, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Orientation", value: displayOrV1(project.orientation, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Pente", value: displayOrV1(project.slope, PDF_TEXT.CLIENT_UNKNOWN) }
    ]
  );

  const synthesisLines = [];
  if (Number(reportData.layout.roofCount) > 0) {
    synthesisLines.push(`Nombre de toitures: ${formatNumberFrV1(reportData.layout.roofCount, 0)}`);
  }
  if (Number(project.panelCount) > 0 && Number(project.installedPowerKwp) > 0) {
    synthesisLines.push(`${formatNumberFrV1(project.panelCount, 0)} panneaux installes pour ${formatNumberFrV1(project.installedPowerKwp, 2)} kWc.`);
  }
  if (displayOrV1(project.gridConnectionType, "") !== "") {
    synthesisLines.push(`Raccordement: ${project.gridConnectionType}.`);
  }
  if (displayOrV1(project.batteryLabel, "") !== "") {
    synthesisLines.push(`Batterie: ${project.batteryLabel}.`);
  }

  if (synthesisLines.length > 0) {
    ensurePdfSpaceV1(doc, layout, 34, { sectionTitle: "Synthese du projet" });
    const blockHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
      title: "Synthese installation",
      lines: synthesisLines
    });
    layout.y += blockHeight + PdfReportThemeV1.spacing.sm;
  }
}

export async function renderPdfLayoutSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const project = reportData.project || {};
  addSectionTitleV1(doc, layout, "Implantation photovoltaïque");

  const imageBlockHeight = 120;
  ensurePdfSpaceV1(doc, layout, imageBlockHeight + 12, { sectionTitle: "Implantation photovoltaïque" });
  if (reportData.layout.studyImage) {
    await addImageContainV1(doc, reportData.layout.studyImage, layout.x, layout.y, layout.contentWidth, imageBlockHeight);
  } else {
    doc.rect(layout.x, layout.y, layout.contentWidth, imageBlockHeight);
    text(doc, PDF_TEXT.IMG_MISSING, layout.pageWidth / 2, layout.y + 60, {
      textOptions: { align: "center" },
      color: PdfReportThemeV1.colors.muted
    });
  }
  layout.y += imageBlockHeight + PdfReportThemeV1.spacing.md;

  const layoutSummaryHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Synthese calepinage",
    lines: [
      `Orientation: ${displayOrV1(project.orientation, PDF_TEXT.CLIENT_UNKNOWN)}`,
      `Pente: ${displayOrV1(project.slope, PDF_TEXT.CLIENT_UNKNOWN)}`,
      `Nombre panneaux: ${formatNumberFrV1(reportData.layout.panelCount, 0)}`,
      `Surface / toitures: ${formatNumberFrV1(reportData.layout.roofCount, 0)} toiture(s)`,
      `Puissance: ${formatPowerKwc(reportData.layout.installedPowerKwp, 2)}`,
      `Production: ${formatEnergyKwh(reportData.production.annualProductionKwh, 0)}`
    ]
  });
  layout.y += layoutSummaryHeight + PdfReportThemeV1.spacing.sm;

  addTableV1(doc, layout, {
    title: "Repartition par toiture",
    columns: [
      { key: "roofLabel", label: "Toiture", width: 28 },
      { key: "panelCount", label: "Panneaux", width: 14 },
      { key: "powerKwp", label: "Puissance", width: 16 },
      { key: "orientation", label: "Orientation", width: 22 },
      { key: "slope", label: "Pente", width: 20 }
    ],
    rows: (reportData.layout.roofTable || []).map((row) => ({
      ...row,
      powerKwp: `${formatNumberFrV1(row.powerKwp, 2)} kWc`
    }))
  });
}

function drawMonthlyBarsV1(doc, layout, monthlyValues) {
  const values = Array.isArray(monthlyValues) ? monthlyValues : Array(12).fill(0);
  const labels = ["Jan", "Fev", "Mar", "Avr", "Mai", "Jun", "Jul", "Aou", "Sep", "Oct", "Nov", "Dec"];
  const max = Math.max(...values.map((value) => Number(value) || 0), 1);
  const chartHeight = 56;
  const barWidth = (layout.contentWidth - 22) / 12;

  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.rect(layout.x, layout.y, layout.contentWidth, chartHeight + 14);

  for (let index = 0; index < 12; index += 1) {
    const v = Math.max(0, Number(values[index]) || 0);
    const h = (v / max) * chartHeight;
    const barX = layout.x + 8 + index * barWidth;
    const barY = layout.y + chartHeight - h + 6;
    doc.setFillColor(PdfReportThemeV1.colors.primary);
    doc.rect(barX, barY, Math.max(3, barWidth - 4), h, "F");
    text(doc, labels[index], barX + ((barWidth - 4) / 2), layout.y + chartHeight + 11, {
      size: 7,
      textOptions: { align: "center" }
    });
  }

  return chartHeight + 16;
}

function drawAnnualSummaryChartV1(doc, layout, annualValue) {
  const safeAnnual = Math.max(0, Number(annualValue) || 0);
  const blockHeight = 26;
  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.roundedRect(layout.x, layout.y, layout.contentWidth, blockHeight, 2, 2, "S");
  text(doc, "Production annuelle", layout.x + 4, layout.y + 7, {
    size: PdfReportThemeV1.typography.small,
    color: TOKENS.colors.muted
  });
  text(doc, formatEnergyKwh(safeAnnual, 0), layout.x + 4, layout.y + 16, {
    size: PdfReportThemeV1.typography.cardValuePt,
    style: "bold",
    color: TOKENS.colors.primary
  });
  return blockHeight + PdfReportThemeV1.spacing.sm;
}

function drawProductionCurveV1(doc, layout, monthlyValues) {
  const values = Array.isArray(monthlyValues) ? monthlyValues.map((v) => Math.max(0, Number(v) || 0)) : Array(12).fill(0);
  const max = Math.max(...values, 1);
  const curveHeight = 40;
  const curveWidth = layout.contentWidth;
  const startX = layout.x;
  const startY = layout.y;
  const step = curveWidth / 11;

  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.rect(startX, startY, curveWidth, curveHeight + 8);

  let previousX = startX;
  let previousY = startY + curveHeight - ((values[0] / max) * curveHeight) + 4;
  doc.setDrawColor(TOKENS.colors.accentDark);
  for (let index = 1; index < values.length; index += 1) {
    const currentX = startX + (index * step);
    const currentY = startY + curveHeight - ((values[index] / max) * curveHeight) + 4;
    doc.line(previousX, previousY, currentX, currentY);
    previousX = currentX;
    previousY = currentY;
  }
  return curveHeight + 12;
}

export async function renderPdfProductionSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Etude de production - Synthese");

  addFourMetricGridV1(doc, layout, [
    { label: "Production annuelle", value: formatEnergyKwh(reportData.production.annualProductionKwh, 0) },
    { label: "Puissance", value: formatPowerKwc(reportData.production.installedPowerKwp, 2) },
    { label: "Productible", value: `${formatNumberFrV1(reportData.production.specificYield, 0)} kWh/kWc` },
    { label: "Autoconsommation", value: formatPercentFrV1(reportData.production.autoconsumptionRatePercent) }
  ]);

  ensurePdfSpaceV1(doc, layout, 140, { sectionTitle: "Etude de production - Synthese" });
  const annualUsed = drawAnnualSummaryChartV1(doc, layout, reportData.production.annualProductionKwh);
  layout.y += annualUsed;

  const monthlyUsed = drawMonthlyBarsV1(doc, layout, reportData.production.monthlyProductionKwh);
  layout.y += monthlyUsed + PdfReportThemeV1.spacing.sm;

  const curveUsed = drawProductionCurveV1(doc, layout, reportData.production.monthlyProductionKwh);
  layout.y += curveUsed + PdfReportThemeV1.spacing.sm;

  addTableV1(doc, layout, {
    title: "Tableau synthese production",
    columns: [
      { key: "metric", label: "Indicateur", width: 55 },
      { key: "value", label: "Valeur", width: 45, align: "right" }
    ],
    rows: [
      { metric: "Production annuelle", value: formatEnergyKwh(reportData.production.annualProductionKwh, 0) },
      { metric: "Puissance installee", value: formatPowerKwc(reportData.production.installedPowerKwp, 2) },
      { metric: "Productible", value: `${formatNumberFrV1(reportData.production.specificYield, 0)} kWh/kWc` },
      { metric: "Autoconsommation", value: formatPercentFrV1(reportData.production.autoconsumptionRatePercent, 1) }
    ]
  });

  addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Hypotheses",
    lines: [
      `Pertes estimees: ${formatPercentFrV1(reportData.production.assumptions.lossesPercent, 1)}`,
      `Prix energie: ${formatCurrencyFrV1(reportData.production.assumptions.priceEuroPerKwh)} / kWh`
    ]
  });
}

export async function renderPdfFinanceSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Analyse financière - Synthese");

  addFourMetricGridV1(doc, layout, [
    { label: "Investissement TTC", value: formatCurrencyFrV1(reportData.finance.installationCostTtc) },
    { label: "Montant HT", value: formatCurrencyFrV1(reportData.finance.totalHt) },
    { label: "TVA", value: formatCurrencyFrV1(reportData.finance.totalVat) },
    { label: "Economie annuelle", value: formatCurrencyFrV1(reportData.finance.annualSavingEuro) }
  ]);

  addFourMetricGridV1(doc, layout, [
    { label: "Mensualite theorique", value: formatCurrencyFrV1(reportData.finance.monthlySavingEuro) },
    { label: "Reste mensuel", value: formatCurrencyFrV1(reportData.finance.netMonthlyBalanceEuro) },
    { label: "Retour simple", value: formatYears(reportData.finance.simplePaybackYears, 1) },
    { label: "Cout net", value: formatCurrencyFrV1(reportData.finance.netGainEuro) }
  ]);

  const keyPointsHeight = addWarningBoxV1(doc, layout.x, layout.y, layout.contentWidth, "Points cles: verifier les hypotheses financieres, le profil de consommation et la projection des prix de l'energie.");
  layout.y += keyPointsHeight + PdfReportThemeV1.spacing.md;

  addTableV1(doc, layout, {
    title: "Analyse financière - Evolution",
    columns: [
      { key: "year", label: "Annee", width: 10 },
      { key: "annualCostBeforePv", label: "Avant PV", width: 20 },
      { key: "annualCostAfterPv", label: "Apres PV", width: 20 },
      { key: "annualSavingEuro", label: "Economie", width: 18 },
      { key: "cumulativeSavings", label: "Cumule", width: 18 },
      { key: "cumulativeBalance", label: "Solde", width: 18 }
    ],
    rows: (reportData.finance.yearly || []).map((row) => ({
      year: row.year,
      annualCostBeforePv: formatCurrencyFrV1(row.annualCostBeforePv),
      annualCostAfterPv: formatCurrencyFrV1(row.annualCostAfterPv),
      annualSavingEuro: formatCurrencyFrV1(row.annualSavingEuro),
      cumulativeSavings: formatCurrencyFrV1(row.cumulativeSavings),
      cumulativeBalance: formatCurrencyFrV1(row.cumulativeBalance)
    }))
  });
}

export async function renderPdfQuotationSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Devis");

  addTwoColumnLayoutV1(
    doc,
    layout,
    (left) => addInfoCardV1(doc, left.x, left.y, left.width, {
      title: "Client",
      lines: [reportData.client.fullName, reportData.client.fullAddress, reportData.client.phone, reportData.client.email]
    }),
    (right) => addInfoCardV1(doc, right.x, right.y, right.width, {
      title: "Informations devis",
      lines: [
        `Reference: ${reportData.quotation.reference}`,
        `Date: ${reportData.quotation.date}`,
        `Validite: ${reportData.quotation.validityDate}`
      ]
    })
  );

  addTableV1(doc, layout, {
    title: "Lignes de devis",
    rowHeight: 6.2,
    columns: [
      { key: "line", label: "Ligne", width: 7, align: "center" },
      { key: "designation", label: "Designation", width: 41, align: "left", noWrap: true, maxChars: 56 },
      { key: "reference", label: "Reference", width: 10, align: "left", noWrap: true, maxChars: 12 },
      { key: "quantity", label: "Qte", width: 8, align: "right" },
      { key: "unit", label: "U", width: 6, align: "center" },
      { key: "unitPriceHt", label: "Prix U HT", width: 12, align: "right" },
      { key: "vatRate", label: "TVA", width: 8, align: "right" },
      { key: "totalHt", label: "Total HT", width: 14, align: "right" }
    ],
    rows: reportData.quotation.items.map((item, index) => ({
      line: item.code || index + 1,
      designation: item.designation,
      reference: item.reference,
      quantity: formatNumberFrV1(item.quantity, 0),
      unit: item.unit,
      unitPriceHt: formatCurrencyFrV1(item.unitPriceHt),
      vatRate: formatPercentFrV1(item.vatRate, 1),
      totalHt: formatCurrencyFrV1(item.totalHt)
    }))
  });

  const summaryHintHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Lecture commerciale",
    lines: [
      "Le recapitulatif financier complet, les conditions de paiement et les signatures sont presentes en fin de dossier.",
      "Les garanties detaillees sont conservees dans la section Garanties et engagements."
    ]
  });
  layout.y += summaryHintHeight + PdfReportThemeV1.spacing.sm;
}

export async function renderPdfElectricalDiagramSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Schema unifilaire photovoltaique");

  const targetHeight = layout.pageHeight - layout.marginTop - layout.marginBottom - layout.headerHeight - layout.footerHeight - 20;
  ensurePdfSpaceV1(doc, layout, targetHeight, {
    sectionTitle: "Schema unifilaire photovoltaique",
    orientation: "landscape"
  });

  if (reportData.electricalDiagram.pngDataUrl) {
    await addImageContainV1(doc, reportData.electricalDiagram.pngDataUrl, layout.x, layout.y, layout.contentWidth, targetHeight - 30);
  } else {
    doc.rect(layout.x, layout.y, layout.contentWidth, targetHeight - 30);
    text(doc, PDF_TEXT.DIAGRAM_MISSING, layout.pageWidth / 2, layout.y + 45, {
      textOptions: { align: "center" },
      color: PdfReportThemeV1.colors.muted
    });
  }

  layout.y += targetHeight - 25;
  addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Cartouche schema",
    lines: [
      `Client: ${reportData.client.fullName}`,
      `Adresse: ${reportData.client.fullAddress}`,
      `Reference: ${reportData.project.reference}`,
      `Onduleur: ${reportData.project.inverterModel}`,
      `Puissance: ${formatNumberFrV1(reportData.project.installedPowerKwp, 2)} kWc`,
      `Revision: ${reportData.electricalDiagram.revision || 1}`,
      `Date: ${formatDateFrV1(reportData.electricalDiagram.generatedAt || reportData.generatedAt)}`
    ]
  });
}

export async function renderPdfEquipmentSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const families = reportData.equipment || {};
  const allItems = Object.entries(families).flatMap(([familyName, items]) => {
    const normalized = Array.isArray(items) ? items : [];
    return normalized.map((item) => ({ ...item, familyName }));
  });

  addSectionTitleV1(doc, layout, "Materiels selectionnes");

  if (!allItems.length) {
    const h = addWarningBoxV1(doc, layout.x, layout.y, layout.contentWidth, "Aucun materiel disponible.");
    layout.y += h + PdfReportThemeV1.spacing.md;
    return;
  }

  const cardWidth = (layout.contentWidth - 8) / 2;

  const drawEquipmentFiche = async (item, x, y, width) => {
    const imageHeight = 18;
    const imageWidth = 26;
    const ficheHeight = 44;
    doc.setDrawColor(PdfReportThemeV1.colors.border);
    doc.roundedRect(x, y, width, ficheHeight, 2, 2, "S");

    if (item?.imageDataUrl) {
      await addImageContainV1(doc, item.imageDataUrl, x + 3, y + 3, imageWidth, imageHeight);
    } else {
      doc.setDrawColor(PdfReportThemeV1.colors.border);
      doc.rect(x + 3, y + 3, imageWidth, imageHeight);
      text(doc, "PHOTO", x + 3 + (imageWidth / 2), y + 12, {
        size: PdfReportThemeV1.typography.caption,
        color: TOKENS.colors.muted,
        textOptions: { align: "center" }
      });
    }

    const lines = [
      item.title,
      `Marque/Modele: ${item.reference}`,
      `Quantite: ${formatNumberFrV1(item.quantity, 0)}`,
      `Garantie: ${item.warranty}`,
      `Caracteristiques: ${item.characteristics}`
    ];
    let lineY = y + 6;
    lines.forEach((lineText, idx) => {
      const wrapped = wrapText(doc, lineText, width - imageWidth - 10);
      text(doc, wrapped, x + imageWidth + 6, lineY, {
        size: idx === 0 ? PdfReportThemeV1.typography.small : PdfReportThemeV1.typography.caption,
        style: idx === 0 ? "bold" : "normal",
        color: idx === 0 ? TOKENS.colors.primary : TOKENS.colors.text
      });
      lineY += idx === 0 ? 5.4 : 4.3;
    });
  };

  for (let i = 0; i < allItems.length; i += 2) {
    ensurePdfSpaceV1(doc, layout, 52, { sectionTitle: "Materiels selectionnes" });
    const left = allItems[i];
    const right = allItems[i + 1] || null;

    await drawEquipmentFiche({
      ...left,
      title: `${left.title} (${left.familyName})`
    }, layout.x, layout.y, cardWidth);

    if (right) {
      await drawEquipmentFiche({
        ...right,
        title: `${right.title} (${right.familyName})`
      }, layout.x + cardWidth + 8, layout.y, cardWidth);
    }

    layout.y += 46;
  }
}

export async function renderPdfWarrantiesSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Garanties et engagements");

  const rows = [
    { label: "Garantie panneaux", value: reportData.warranties.panneaux },
    { label: "Garantie performance", value: reportData.warranties.performance },
    { label: "Garantie onduleur", value: reportData.warranties.onduleur },
    { label: "Garantie batterie", value: reportData.warranties.batterie },
    { label: "Garantie pose", value: reportData.warranties.pose },
    { label: "Assistance", value: reportData.warranties.assistance }
  ];

  addTableV1(doc, layout, {
    columns: [
      { key: "label", label: "Element", width: 30 },
      { key: "value", label: "Details", width: 70 }
    ],
    rows
  });
}

function drawPseudoQrCodeV1(doc, x, y, size, payload) {
  const safePayload = String(payload || "SCTD");
  let seed = 0;
  for (let i = 0; i < safePayload.length; i += 1) {
    seed = (seed * 31 + safePayload.charCodeAt(i)) % 2147483647;
  }

  const grid = 21;
  const cell = size / grid;
  doc.setDrawColor(TOKENS.colors.border);
  doc.rect(x, y, size, size);

  const drawFinder = (fx, fy) => {
    doc.setFillColor(TOKENS.colors.primary);
    doc.rect(x + (fx * cell), y + (fy * cell), cell * 7, cell * 7, "F");
    doc.setFillColor(TOKENS.colors.background);
    doc.rect(x + ((fx + 1) * cell), y + ((fy + 1) * cell), cell * 5, cell * 5, "F");
    doc.setFillColor(TOKENS.colors.primary);
    doc.rect(x + ((fx + 2) * cell), y + ((fy + 2) * cell), cell * 3, cell * 3, "F");
  };

  drawFinder(1, 1);
  drawFinder(grid - 8, 1);
  drawFinder(1, grid - 8);

  doc.setFillColor(TOKENS.colors.primary);
  for (let row = 0; row < grid; row += 1) {
    for (let col = 0; col < grid; col += 1) {
      const inFinder = (row < 9 && col < 9)
        || (row < 9 && col > grid - 10)
        || (row > grid - 10 && col < 9);
      if (inFinder) {
        continue;
      }
      seed = (1103515245 * seed + 12345) & 0x7fffffff;
      if ((seed % 5) < 2) {
        doc.rect(x + (col * cell), y + (row * cell), cell, cell, "F");
      }
    }
  }
}

function renderPremiumRecapV1(doc, layout, reportData) {
  ensurePdfSpaceV1(doc, layout, 98, { sectionTitle: "Recapitulatif final" });
  addSectionTitleV1(doc, layout, "Recapitulatif final");

  const totalsRows = [
    ["TOTAL HT", formatCurrencyFrV1(reportData.quotation.totals.totalHt)],
    ["TVA", formatCurrencyFrV1(reportData.quotation.totals.totalVat)],
    ["TOTAL TTC", formatCurrencyFrV1(reportData.quotation.totals.totalTtc)],
    ["NET A PAYER", formatCurrencyFrV1(reportData.quotation.totals.netPayableTtc)]
  ];

  const totalsCardHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Synthese financiere",
    lines: totalsRows.map(([label, value]) => `${label}: ${value}`)
  });
  layout.y += totalsCardHeight + PdfReportThemeV1.spacing.sm;

  const paymentCardHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth * 0.64, {
    title: "Conditions de paiement",
    lines: [
      `Acompte 30% a la commande: ${formatCurrencyFrV1(reportData.quotation.payment.deposit30)}`,
      `Acompte 50% a la livraison: ${formatCurrencyFrV1(reportData.quotation.payment.deposit50)}`,
      `Solde 20% a la reception: ${formatCurrencyFrV1(reportData.quotation.payment.deposit20)}`,
      "Reglement par virement ou cheque."
    ]
  });

  const qrSize = 30;
  const qrX = layout.x + layout.contentWidth - qrSize;
  const qrY = layout.y;
  drawPseudoQrCodeV1(doc, qrX, qrY, qrSize, `${reportData.project.reference}|${reportData.client.fullName}`);
  text(doc, "QR Code dossier", qrX + (qrSize / 2), qrY + qrSize + 4, {
    size: PdfReportThemeV1.typography.caption,
    textOptions: { align: "center" },
    color: TOKENS.colors.muted
  });

  layout.y += Math.max(paymentCardHeight, qrSize + 8) + PdfReportThemeV1.spacing.sm;

  const signatureGap = 8;
  const signatureWidth = (layout.contentWidth - signatureGap) / 2;
  const signatureY = layout.y;
  const signatureHeight = addSignatureBoxV1(doc, layout.x, signatureY, signatureWidth, "Signature client");
  const companySignatureX = layout.x + signatureWidth + signatureGap;
  addSignatureBoxV1(doc, companySignatureX, signatureY, signatureWidth, "Signature SCTD");
  addCompanyStampAndSignatureV1(doc, companySignatureX, signatureY, signatureWidth, signatureHeight);
  layout.y += signatureHeight + PdfReportThemeV1.spacing.md;
}

export async function renderPdfTermsSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  renderPremiumRecapV1(doc, layout, reportData);
  addSectionTitleV1(doc, layout, "Conditions generales");

  const blocks = String(reportData.terms.cgvText || "").split(/\n\n+/).filter(Boolean);
  blocks.forEach((block) => {
    const lines = wrapText(doc, block, layout.contentWidth);
    const required = lines.length * 4 + 6;
    ensurePdfSpaceV1(doc, layout, required, { sectionTitle: "Conditions generales" });
    text(doc, lines, layout.x, layout.y + 4);
    layout.y += required;
  });
}

export async function renderPdfAnnexesSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Annexes techniques");
  const annexes = Array.isArray(reportData.terms.annexes) ? reportData.terms.annexes : [];
  annexes.forEach((item, index) => {
    ensurePdfSpaceV1(doc, layout, 10, { sectionTitle: "Annexes techniques" });
    text(doc, `${index + 1}. ${item}`, layout.x, layout.y + 4);
    layout.y += 8;
  });
}
