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
import { FOOTER_SAFE_ZONE_MM } from "./template/SCTDPdfLayoutEngine.js?cb=20260730-pdf-template-v110";

const TOKENS = SCTD_PDF_TOKENS;
const MODULE_EMPTY_MESSAGE = "Cette partie de l'etude sera disponible apres finalisation du calepinage et des calculs.";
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

export function sanitizePdfText(value, fallback = "") {
  const raw = String(value ?? fallback ?? "");
  const normalized = raw
    .replace(/\s+,/g, ",")
    .replace(/,+\s*,+/g, ", ")
    .replace(/,\s*([,;:.])/g, "$1")
    .replace(/,\s*(Information\s+a\s+completer|Information\s+a\s+compl[ée]ter)/gi, " - $1")
    .replace(/\s+-\s*,/g, " - ")
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return normalized || String(fallback ?? "");
}

function isPositiveNumber(value) {
  return Number.isFinite(Number(value)) && Number(value) > 0;
}

function hasNonEmptyText(value) {
  return String(value ?? "").trim().length > 0;
}

function hasMonthlyData(values) {
  return Array.isArray(values) && values.some((value) => isPositiveNumber(value));
}

function renderGraphicFallbackV1(doc, x, y, width, height) {
  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.roundedRect(x, y, width, height, 2, 2, "S");
  doc.setDrawColor(TOKENS.colors.accentDark);
  doc.line(x + 8, y + height - 12, x + width - 8, y + 12);
  doc.line(x + 8, y + height - 20, x + width - 18, y + 12);
  doc.setFillColor(TOKENS.colors.surface);
  doc.roundedRect(x + 8, y + 8, Math.max(40, width * 0.38), 16, 2, 2, "FD");
  text(doc, "Projet photovoltaïque SCTD", x + 12, y + 18, {
    size: PdfReportThemeV1.typography.subsectionTitle,
    style: "bold",
    color: TOKENS.colors.primary
  });
}

function renderCompactMissingDataBoxV1(doc, layout, moduleTitle) {
  ensurePdfSpaceV1(doc, layout, 45, { sectionTitle: moduleTitle });
  addSectionTitleV1(doc, layout, moduleTitle);
  const boxHeight = Math.min(45, 34);
  doc.setFillColor(TOKENS.colors.surface);
  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.roundedRect(layout.x, layout.y, layout.contentWidth, boxHeight, 2, 2, "FD");
  text(doc, MODULE_EMPTY_MESSAGE, layout.x + 4, layout.y + 14, {
    size: PdfReportThemeV1.typography.body,
    color: TOKENS.colors.muted
  });
  layout.y += boxHeight + PdfReportThemeV1.spacing.sm;
}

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
  const footerLimit = layout.pageHeight - layout.marginBottom - layout.footerHeight - FOOTER_SAFE_ZONE_MM;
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
  return sanitizePdfText(value, fallback)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, "-");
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

  doc.setFillColor(TOKENS.colors.primary);
  doc.rect(0, 0, 26, layout.pageHeight, "F");

  await addImageContainV1(doc, branding.logoUrl, layout.pageWidth / 2 - 27, layout.y + 8, 54, 22);
  text(doc, "ÉTUDE PHOTOVOLTAÏQUE PERSONNALISÉE", layout.pageWidth / 2, layout.y + 40, {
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
      `Client: ${displayOrV1(client.fullName, "Projet photovoltaïque en préparation")}`,
      `Adresse chantier: ${displayOrV1(client.fullAddress, PDF_TEXT.ADDRESS_UNKNOWN)}`,
      `Référence: ${displayOrV1(project.reference, PDF_TEXT.CLIENT_UNKNOWN)}`,
      `Date: ${displayOrV1(project.date, PDF_TEXT.CLIENT_UNKNOWN)}`,
      `Puissance étudiée: ${isPositiveNumber(project.installedPowerKwp) ? formatPowerKwc(project.installedPowerKwp, 2) : "Calcul en attente"}`,
      `Type installation: ${displayOrV1(project.installationType, "Photovoltaïque")}`,
      `Stockage: ${displayOrV1(project.batteryLabel, "Sans stockage")}`
    ]
  });

  const imageY = layout.y + 52 + coverMetaHeight + 6;
  const imageHeight = 98;
  if (reportData.layout.studyImage) {
    await addImageContainV1(doc, reportData.layout.studyImage, layout.marginLeft, imageY, layout.contentWidth, imageHeight);
  } else {
    renderGraphicFallbackV1(doc, layout.marginLeft, imageY, layout.contentWidth, imageHeight);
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

export async function renderPdfCompanyPresentationSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "SCTD INDUSTRIES");

  const introHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Votre partenaire photovoltaïque",
    lines: [
      "SCTD INDUSTRIES accompagne les projets photovoltaïques de l'étude au suivi après mise en service.",
      "Adresse: 699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny",
      `Téléphone: ${displayOrV1(reportData.branding.phone, "04 84 80 01 28")}`,
      `Email: ${displayOrV1(reportData.branding.email, "sctd.pro@gmail.com")}`,
      `Site: ${displayOrV1(reportData.branding.website, "installationpanneausolaire.fr")}`,
      "SIREN: 453864829 | TVA: FR67453864829",
      "Assurances: responsabilité civile et décennale"
    ]
  });
  layout.y += introHeight + PdfReportThemeV1.spacing.sm;

  addTwoColumnLayoutV1(
    doc,
    layout,
    (left) => addInfoCardV1(doc, left.x, left.y, left.width, {
      title: "ÉTUDE PERSONNALISÉE",
      lines: ["Analyse du site, dimensionnement et calepinage."]
    }),
    (right) => addInfoCardV1(doc, right.x, right.y, right.width, {
      title: "MATÉRIELS SÉLECTIONNÉS",
      lines: ["Panneaux, onduleurs et stockage adaptés au projet."]
    })
  );

  addTwoColumnLayoutV1(
    doc,
    layout,
    (left) => addInfoCardV1(doc, left.x, left.y, left.width, {
      title: "INSTALLATION ET MISE EN SERVICE",
      lines: ["Pose, raccordement, paramétrage et accompagnement."]
    }),
    (right) => addInfoCardV1(doc, right.x, right.y, right.width, {
      title: "SUIVI ET GARANTIES",
      lines: ["Assistance, garanties fabricants et accompagnement après installation."]
    })
  );
}

export async function renderPdfProjectSummaryV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Synthèse du projet");

  const production = reportData.production;
  const finance = reportData.finance;
  const project = reportData.project;
  const valueOrPending = (value, formatter) => (isPositiveNumber(value) ? formatter(value) : "Calcul en attente");

  const summaryItems = [
    {
      label: "Puissance installée",
      value: valueOrPending(project.installedPowerKwp, (v) => formatPowerKwc(v, 2))
    },
    {
      label: "Nombre de panneaux",
      value: valueOrPending(project.panelCount, (v) => formatNumberFrV1(v, 0))
    },
    {
      label: "Production annuelle",
      value: valueOrPending(production.annualProductionKwh, (v) => formatEnergyKwh(v, 0))
    },
    {
      label: "Économies annuelles",
      value: valueOrPending(finance.annualSavingEuro, (v) => formatCurrencyFrV1(v))
    },
    {
      label: "Autoconsommation",
      value: valueOrPending(production.autoconsumptionRatePercent, (v) => formatPercentFrV1(v, 1))
    },
    {
      label: "Autonomie",
      value: valueOrPending(production.autonomyRatePercent, (v) => formatPercentFrV1(v, 1))
    },
    {
      label: "Retour simple",
      value: valueOrPending(finance.simplePaybackYears, (v) => formatYears(v, 1))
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
      { label: "Téléphone", value: displayOrV1(reportData.client.phone, "") },
      { label: "Email", value: displayOrV1(reportData.client.email, "") },
      { label: "Adresse", value: displayOrV1(reportData.client.fullAddress, "") }
    ],
    "Projet",
    [
      { label: "Référence", value: displayOrV1(project.reference, "") },
      { label: "Date", value: displayOrV1(project.date, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Offre", value: displayOrV1(project.offerName, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Raccordement", value: displayOrV1(project.gridConnectionType, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Orientation", value: displayOrV1(project.orientation, PDF_TEXT.CLIENT_UNKNOWN) },
      { label: "Pente", value: displayOrV1(project.slope, PDF_TEXT.CLIENT_UNKNOWN) }
    ].filter((row) => hasNonEmptyText(row.value))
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
    ensurePdfSpaceV1(doc, layout, 34, { sectionTitle: "Synthèse du projet" });
    const blockHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
      title: "Synthèse installation",
      lines: synthesisLines
    });
    layout.y += blockHeight + PdfReportThemeV1.spacing.sm;
  }
}

export async function renderPdfLayoutSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const project = reportData.project || {};
  const roofRows = Array.isArray(reportData.layout.roofTable) ? reportData.layout.roofTable.filter((row) => isPositiveNumber(row.panelCount)) : [];
  const hasLayoutData = hasNonEmptyText(reportData.layout.studyImage) || roofRows.length > 0 || isPositiveNumber(reportData.layout.panelCount);
  if (!hasLayoutData) {
    renderCompactMissingDataBoxV1(doc, layout, "Implantation et calepinage");
    return;
  }

  addSectionTitleV1(doc, layout, "Implantation et calepinage");

  const imageBlockHeight = 120;
  ensurePdfSpaceV1(doc, layout, imageBlockHeight + 12, { sectionTitle: "Implantation photovoltaïque" });
  if (reportData.layout.studyImage) {
    await addImageContainV1(doc, reportData.layout.studyImage, layout.x, layout.y, layout.contentWidth, imageBlockHeight);
  } else {
    renderGraphicFallbackV1(doc, layout.x, layout.y, layout.contentWidth, imageBlockHeight);
  }
  layout.y += imageBlockHeight + PdfReportThemeV1.spacing.md;

  const layoutSummaryHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Synthèse calepinage",
    lines: [
      `Orientation: ${displayOrV1(project.orientation, PDF_TEXT.CLIENT_UNKNOWN)}`,
      `Pente: ${displayOrV1(project.slope, PDF_TEXT.CLIENT_UNKNOWN)}`,
      `Nombre panneaux: ${formatNumberFrV1(reportData.layout.panelCount, 0)}`,
      `Nombre toitures: ${formatNumberFrV1(reportData.layout.roofCount, 0)}`,
      `Puissance: ${formatPowerKwc(reportData.layout.installedPowerKwp, 2)}`,
      `Production: ${formatEnergyKwh(reportData.production.annualProductionKwh, 0)}`
    ]
  });
  layout.y += layoutSummaryHeight + PdfReportThemeV1.spacing.sm;

  if (roofRows.length === 0) {
    return;
  }

  addTableV1(doc, layout, {
    title: "Répartition par toiture",
    columns: [
      { key: "roofLabel", label: "Toiture", width: 28 },
      { key: "panelCount", label: "Panneaux", width: 14 },
      { key: "powerKwp", label: "Puissance", width: 16 },
      { key: "orientation", label: "Orientation", width: 22 },
      { key: "slope", label: "Pente", width: 20 }
    ],
    rows: roofRows.map((row) => ({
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
  const hasAnnual = isPositiveNumber(reportData.production.annualProductionKwh);
  const hasMonthly = hasMonthlyData(reportData.production.monthlyProductionKwh);

  if (!hasAnnual && !hasMonthly) {
    renderCompactMissingDataBoxV1(doc, layout, "Production photovoltaïque");
    return;
  }

  addSectionTitleV1(doc, layout, "Production photovoltaïque — Synthèse");
  addFourMetricGridV1(doc, layout, [
    { label: "Production annuelle", value: hasAnnual ? formatEnergyKwh(reportData.production.annualProductionKwh, 0) : "Calcul en attente" },
    { label: "Puissance", value: isPositiveNumber(reportData.production.installedPowerKwp) ? formatPowerKwc(reportData.production.installedPowerKwp, 2) : "Calcul en attente" },
    { label: "Productible", value: isPositiveNumber(reportData.production.specificYield) ? `${formatNumberFrV1(reportData.production.specificYield, 0)} kWh/kWc` : "Calcul en attente" },
    { label: "Autoconsommation", value: isPositiveNumber(reportData.production.autoconsumptionRatePercent) ? formatPercentFrV1(reportData.production.autoconsumptionRatePercent) : "Calcul en attente" }
  ]);

  if (hasAnnual) {
    ensurePdfSpaceV1(doc, layout, 40, { sectionTitle: "Production photovoltaïque — Synthèse" });
    layout.y += drawAnnualSummaryChartV1(doc, layout, reportData.production.annualProductionKwh);
  }

  if (hasMonthly) {
    ensurePdfSpaceV1(doc, layout, 120, { sectionTitle: "Production photovoltaïque — Synthèse" });
    layout.y += drawMonthlyBarsV1(doc, layout, reportData.production.monthlyProductionKwh) + PdfReportThemeV1.spacing.sm;
    layout.y += drawProductionCurveV1(doc, layout, reportData.production.monthlyProductionKwh) + PdfReportThemeV1.spacing.sm;

    addTableV1(doc, layout, {
      title: "Tableau mensuel",
      columns: [
        { key: "month", label: "Mois", width: 16 },
        { key: "production", label: "Production", width: 22, align: "right" }
      ],
      rows: ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"].map((month, index) => ({
        month,
        production: `${formatNumberFrV1(reportData.production.monthlyProductionKwh[index] || 0, 0)} kWh`
      }))
    });
  }

  const hypothesesHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Hypothèses de calcul",
    lines: [
      "La production présentée est une estimation issue des caractéristiques du projet et des hypothèses de calcul renseignées.",
      `Pertes système: ${isPositiveNumber(reportData.production.assumptions.lossesPercent) ? formatPercentFrV1(reportData.production.assumptions.lossesPercent, 1) : "Calcul en attente"}`,
      `Prix énergie: ${isPositiveNumber(reportData.production.assumptions.priceEuroPerKwh) ? `${formatCurrencyFrV1(reportData.production.assumptions.priceEuroPerKwh)} / kWh` : "Calcul en attente"}`
    ]
  });
  layout.y += hypothesesHeight + PdfReportThemeV1.spacing.sm;
}

export async function renderPdfFinanceSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const yearlyRows = Array.isArray(reportData.finance.yearly) ? reportData.finance.yearly : [];
  const hasFinanceData = isPositiveNumber(reportData.finance.installationCostTtc)
    || isPositiveNumber(reportData.finance.annualSavingEuro)
    || yearlyRows.length > 0;

  if (!hasFinanceData) {
    renderCompactMissingDataBoxV1(doc, layout, "Analyse financière");
    return;
  }

  addSectionTitleV1(doc, layout, "Analyse financière");
  addFourMetricGridV1(doc, layout, [
    { label: "Investissement TTC", value: isPositiveNumber(reportData.finance.installationCostTtc) ? formatCurrencyFrV1(reportData.finance.installationCostTtc) : "Calcul en attente" },
    { label: "Économies annuelles", value: isPositiveNumber(reportData.finance.annualSavingEuro) ? formatCurrencyFrV1(reportData.finance.annualSavingEuro) : "Calcul en attente" },
    { label: "Mensualité", value: isPositiveNumber(reportData.finance.monthlySavingEuro) ? formatCurrencyFrV1(reportData.finance.monthlySavingEuro) : "Calcul en attente" },
    { label: "Retour simple", value: isPositiveNumber(reportData.finance.simplePaybackYears) ? formatYears(reportData.finance.simplePaybackYears, 1) : "Calcul en attente" }
  ]);

  layout.y += addWarningBoxV1(doc, layout.x, layout.y, layout.contentWidth, "Les résultats financiers sont des estimations établies à partir des données saisies et des hypothèses retenues. Ils ne constituent pas une garantie de résultat.") + PdfReportThemeV1.spacing.sm;

  if (yearlyRows.length === 0) {
    return;
  }

  addTableV1(doc, layout, {
    title: "Projection annuelle",
    columns: [
      { key: "year", label: "Année", width: 15 },
      { key: "annualCostBeforePv", label: "Avant PV", width: 24 },
      { key: "annualCostAfterPv", label: "Après PV", width: 24 },
      { key: "annualSavingEuro", label: "Économie", width: 24 },
      { key: "cumulativeSavings", label: "Cumul", width: 24 }
    ],
    rows: yearlyRows.map((row) => ({
      year: row.year,
      annualCostBeforePv: formatCurrencyFrV1(row.annualCostBeforePv),
      annualCostAfterPv: formatCurrencyFrV1(row.annualCostAfterPv),
      annualSavingEuro: formatCurrencyFrV1(row.annualSavingEuro),
      cumulativeSavings: formatCurrencyFrV1(row.cumulativeSavings)
    }))
  });
}

export async function renderPdfQuotationSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const quoteRows = Array.isArray(reportData.quotation.items)
    ? reportData.quotation.items.filter((item) => isPositiveNumber(item.quantity))
    : [];

  if (quoteRows.length === 0) {
    renderCompactMissingDataBoxV1(doc, layout, "Devis détaillé");
    return;
  }

  addSectionTitleV1(doc, layout, "Devis détaillé");

  addTwoColumnLayoutV1(
    doc,
    layout,
    (left) => addInfoCardV1(doc, left.x, left.y, left.width, {
      title: "Client",
      lines: [reportData.client.fullName, reportData.client.fullAddress, reportData.client.phone, reportData.client.email].filter((lineValue) => hasNonEmptyText(lineValue))
    }),
    (right) => addInfoCardV1(doc, right.x, right.y, right.width, {
      title: "Informations devis",
      lines: [
        `Référence: ${displayOrV1(reportData.quotation.reference, "-")}`,
        `Date: ${displayOrV1(reportData.quotation.date, "-")}`,
        `Validité: ${displayOrV1(reportData.quotation.validityDate, "-")}`
      ]
    })
  );

  addTableV1(doc, layout, {
    title: "Prestations",
    rowHeight: 6.5,
    columns: [
      { key: "line", label: "N°", width: 7, align: "center" },
      { key: "designation", label: "Désignation", width: 58, align: "left" },
      { key: "quantity", label: "Qté", width: 9, align: "right" },
      { key: "unit", label: "Unité", width: 8, align: "center" },
      { key: "unitPriceHt", label: "Prix unitaire HT", width: 18, align: "right" },
      { key: "vatRate", label: "TVA", width: 10, align: "right" },
      { key: "totalHt", label: "Total HT", width: 18, align: "right" }
    ],
    rows: quoteRows.map((item, index) => ({
      line: item.code || index + 1,
      designation: sanitizePdfText(item.designation),
      quantity: formatNumberFrV1(item.quantity, 0),
      unit: item.unit,
      unitPriceHt: formatCurrencyFrV1(item.unitPriceHt),
      vatRate: formatPercentFrV1(item.vatRate, 1),
      totalHt: formatCurrencyFrV1(item.totalHt)
    }))
  });
}

export async function renderPdfElectricalDiagramSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  if (!hasNonEmptyText(reportData.electricalDiagram.pngDataUrl)) {
    return;
  }

  const targetHeight = layout.pageHeight - layout.marginTop - layout.marginBottom - layout.headerHeight - layout.footerHeight - 36;
  ensurePdfSpaceV1(doc, layout, targetHeight + 28, {
    sectionTitle: "Schéma unifilaire",
    orientation: "landscape"
  });

  await addImageContainV1(doc, reportData.electricalDiagram.pngDataUrl, layout.x, layout.y, layout.contentWidth, targetHeight);
  layout.y += targetHeight + PdfReportThemeV1.spacing.sm;

  const cartoucheHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Cartouche schéma",
    lines: [
      `Client: ${displayOrV1(reportData.client.fullName, "-")}`,
      `Adresse: ${displayOrV1(reportData.client.fullAddress, "-")}`,
      `Référence: ${displayOrV1(reportData.project.reference, "-")}`,
      `Onduleur: ${displayOrV1(reportData.project.inverterModel, "-")}`,
      `Puissance: ${formatNumberFrV1(reportData.project.installedPowerKwp, 2)} kWc`,
      `Révision: ${reportData.electricalDiagram.revision || 1}`,
      `Date: ${formatDateFrV1(reportData.electricalDiagram.generatedAt || reportData.generatedAt)}`
    ]
  });
  layout.y += cartoucheHeight + PdfReportThemeV1.spacing.sm;
}

export async function renderPdfEquipmentSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const families = reportData.equipment || {};
  const allItems = Object.entries(families).flatMap(([familyName, items]) => {
    const normalized = Array.isArray(items) ? items : [];
    return normalized
      .filter((item) => isPositiveNumber(item?.quantity))
      .map((item) => ({ ...item, familyName }));
  });

  if (!allItems.length) {
    renderCompactMissingDataBoxV1(doc, layout, "Matériels sélectionnés");
    return;
  }

  addSectionTitleV1(doc, layout, "Matériels sélectionnés");

  const cardWidth = (layout.contentWidth - 8) / 2;

  const drawEquipmentFiche = async (item, x, y, width) => {
    const imageHeight = 18;
    const imageWidth = 26;
    const ficheHeight = 44;
    doc.setDrawColor(PdfReportThemeV1.colors.border);
    doc.roundedRect(x, y, width, ficheHeight, 2, 2, "S");

    if (hasNonEmptyText(item?.imageDataUrl)) {
      await addImageContainV1(doc, item.imageDataUrl, x + 3, y + 3, imageWidth, imageHeight);
    } else {
      renderGraphicFallbackV1(doc, x + 3, y + 3, imageWidth, imageHeight);
    }

    const lines = [
      sanitizePdfText(item.title),
      `Référence: ${displayOrV1(item.reference, "-")}`,
      `Quantité: ${formatNumberFrV1(item.quantity, 0)}`,
      `Garantie: ${displayOrV1(item.warranty, "À préciser")}`,
      `Caractéristiques: ${displayOrV1(item.characteristics, "À préciser")}`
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
    ensurePdfSpaceV1(doc, layout, 52, { sectionTitle: "Matériels sélectionnés" });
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

export async function renderPdfQuoteOptionsSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const source = Array.isArray(reportData.quotation.items) ? reportData.quotation.items : [];
  const optionRows = source
    .filter((item) => hasNonEmptyText(item?.designation) && /option|variante|extension|batterie|borne/i.test(String(item.designation)))
    .map((item, index) => ({
      line: index + 1,
      designation: sanitizePdfText(item.designation),
      quantity: formatNumberFrV1(item.quantity, 0),
      totalHt: formatCurrencyFrV1(item.totalHt)
    }));

  if (optionRows.length === 0) {
    renderCompactMissingDataBoxV1(doc, layout, "Options et variantes");
    return;
  }

  addSectionTitleV1(doc, layout, "Options et variantes");
  const optionsInfoHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Information commerciale",
    lines: [
      "Les options présentées ci-dessous sont proposées à titre indicatif.",
      "Elles sont incluses au devis uniquement après validation explicite du client."
    ]
  });
  layout.y += optionsInfoHeight + PdfReportThemeV1.spacing.sm;

  addTableV1(doc, layout, {
    title: "Détail des options",
    columns: [
      { key: "line", label: "N°", width: 10, align: "center" },
      { key: "designation", label: "Désignation", width: 65 },
      { key: "quantity", label: "Qté", width: 15, align: "right" },
      { key: "totalHt", label: "Montant HT", width: 20, align: "right" }
    ],
    rows: optionRows
  });
}

export async function renderPdfWarrantiesSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Garanties et engagements");

  const rows = [
    { label: "Garantie panneaux", value: displayOrV1(reportData.warranties.panneaux, "À préciser") },
    { label: "Garantie performance", value: displayOrV1(reportData.warranties.performance, "À préciser") },
    { label: "Garantie onduleur", value: displayOrV1(reportData.warranties.onduleur, "À préciser") },
    { label: "Garantie batterie", value: displayOrV1(reportData.warranties.batterie, "À préciser") },
    { label: "Garantie pose", value: displayOrV1(reportData.warranties.pose, "À préciser") },
    { label: "Assistance", value: displayOrV1(reportData.warranties.assistance, "À préciser") }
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
  addSectionTitleV1(doc, layout, "Récapitulatif final");

  const totalsRows = [
    ["TOTAL HT", formatCurrencyFrV1(reportData.quotation.totals.totalHt)],
    ["TVA", formatCurrencyFrV1(reportData.quotation.totals.totalVat)],
    ["TOTAL TTC", formatCurrencyFrV1(reportData.quotation.totals.totalTtc)],
    ["NET A PAYER", formatCurrencyFrV1(reportData.quotation.totals.netPayableTtc)]
  ];

  const totalsCardHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Synthèse financière",
    lines: totalsRows.map(([label, value]) => `${label}: ${value}`)
  });
  layout.y += totalsCardHeight + PdfReportThemeV1.spacing.sm;

  const paymentCardHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth * 0.64, {
    title: "Conditions de paiement",
    lines: [
      `Acompte 30% à la commande: ${formatCurrencyFrV1(reportData.quotation.payment.deposit30)}`,
      `Acompte 50% à la livraison: ${formatCurrencyFrV1(reportData.quotation.payment.deposit50)}`,
      `Solde 20% à la réception: ${formatCurrencyFrV1(reportData.quotation.payment.deposit20)}`,
      "Règlement par virement ou chèque."
    ]
  });

  const qrSize = 30;
  const qrX = layout.x + layout.contentWidth - qrSize;
  const qrY = layout.y;
  drawPseudoQrCodeV1(doc, qrX, qrY, qrSize, `${reportData.project.reference}|${reportData.client.fullName}`);
  text(doc, "QR code dossier", qrX + (qrSize / 2), qrY + qrSize + 4, {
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

export async function renderPdfRecapSignaturesSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  renderPremiumRecapV1(doc, layout, reportData);
}

export async function renderPdfCgvSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const cgvText = String(reportData.terms.cgvText || "").trim();
  if (!cgvText) {
    renderCompactMissingDataBoxV1(doc, layout, "Conditions générales de vente");
    return;
  }

  addSectionTitleV1(doc, layout, "Conditions générales de vente");
  const blocks = cgvText.split(/\n\n+/).filter(Boolean);
  blocks.forEach((block) => {
    const lines = wrapText(doc, block, layout.contentWidth);
    const required = lines.length * 4 + 6;
    ensurePdfSpaceV1(doc, layout, required, { sectionTitle: "Conditions générales de vente" });
    text(doc, lines, layout.x, layout.y + 4);
    layout.y += required;
  });
}

export async function renderPdfTermsSectionV1(pdfContext, reportData) {
  await renderPdfRecapSignaturesSectionV1(pdfContext, reportData);
  await renderPdfCgvSectionV1(pdfContext, reportData);
}

export async function renderPdfAnnexesSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Annexes techniques");
  const annexes = Array.isArray(reportData.terms.annexes) ? reportData.terms.annexes : [];
  if (annexes.length === 0) {
    renderCompactMissingDataBoxV1(doc, layout, "Annexes techniques");
    return;
  }

  addTableV1(doc, layout, {
    title: "Statut des annexes",
    columns: [
      { key: "index", label: "N°", width: 10, align: "center" },
      { key: "title", label: "Annexe", width: 72 },
      { key: "status", label: "Statut", width: 18 }
    ],
    rows: annexes.map((item, index) => ({
      index: index + 1,
      title: sanitizePdfText(item),
      status: index === 0 ? "Inclus" : (index === 1 ? "À fournir" : "Non applicable")
    }))
  });
}
