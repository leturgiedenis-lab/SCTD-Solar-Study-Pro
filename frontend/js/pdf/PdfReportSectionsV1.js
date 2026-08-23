import { PdfReportThemeV1, formatCurrencyFrV1, formatDateFrV1, formatNumberFrV1, formatPercentFrV1 } from "./PdfReportThemeV1.js?cb=20260729-pdf-layout-v5";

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

function compactUrlForPdfV1(rawValue, maxLength = 88) {
  const value = sanitizePdfTextValueV1(rawValue, "");
  if (!value) {
    return "non renseigne";
  }

  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, Math.max(16, maxLength - 3))}...`;
}

async function getImageDimensions(imageData) {
  if (!imageData) {
    return null;
  }
  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth || img.width || 1, height: img.naturalHeight || img.height || 1 });
    };
    img.onerror = () => resolve(null);
    img.src = imageData;
  });
}

export async function addImageContainV1(doc, imageData, x, y, maxWidth, maxHeight) {
  if (!imageData) {
    return { usedWidth: 0, usedHeight: 0 };
  }

  const dims = await getImageDimensions(imageData);
  if (!dims) {
    return { usedWidth: 0, usedHeight: 0 };
  }

  const ratio = Math.min(maxWidth / dims.width, maxHeight / dims.height);
  const drawWidth = Math.max(1, dims.width * ratio);
  const drawHeight = Math.max(1, dims.height * ratio);
  const drawX = x + ((maxWidth - drawWidth) / 2);
  const drawY = y + ((maxHeight - drawHeight) / 2);

  const isPng = String(imageData).startsWith("data:image/png");
  const format = isPng ? "PNG" : "JPEG";
  doc.addImage(imageData, format, drawX, drawY, drawWidth, drawHeight, undefined, "FAST");

  return { usedWidth: drawWidth, usedHeight: drawHeight };
}

export const addPdfImageContainV1 = addImageContainV1;

export async function addPageHeaderV1(doc, layout, sectionTitle, meta = {}) {
  const y = layout.marginTop;
  const h = layout.headerHeight;

  doc.setFillColor("#FFFFFF");
  doc.rect(layout.marginLeft, y, layout.contentWidth, h, "F");
  line(doc, layout.marginLeft, y + h, layout.marginLeft + layout.contentWidth, y + h, PdfReportThemeV1.colors.primary);

  if (meta.logoUrl) {
    await addImageContainV1(doc, meta.logoUrl, layout.marginLeft, y + 1.3, 24, 13);
  }

  text(doc, "SCTD INDUSTRIES", layout.marginLeft + 27, y + 5.2, { size: 10.5, style: "bold", color: PdfReportThemeV1.colors.dark });
  text(doc, sectionTitle || "Etude photovoltaique", layout.marginLeft + 27, y + 9.8, { size: 7.8, color: "#52645E" });

  const rightX = layout.marginLeft + layout.contentWidth;
  const clientLine = String(meta.clientName || "Client non renseigne").trim() || "Client non renseigne";
  const refLine = `Ref. ${meta.reference || "-"}`;
  text(doc, refLine, rightX, y + 5.2, {
    size: 7.8,
    textOptions: { align: "right" }
  });
  text(doc, clientLine, rightX, y + 9.8, {
    size: 7.8,
    textOptions: { align: "right" }
  });

  layout.y = y + h + 5;
  return h + 5;
}

export function addPageFooterV1(doc, layout, meta = {}, pagination = {}) {
  const footerTop = layout.pageHeight - layout.marginBottom - layout.footerHeight;
  line(doc, layout.marginLeft, footerTop, layout.pageWidth - layout.marginRight, footerTop, PdfReportThemeV1.colors.border);

  const leftLabel = `${meta.companyName || "SCTD INDUSTRIES"} - Etude photovoltaique`;
  text(doc, leftLabel, layout.marginLeft, footerTop + 3.8, { size: 7, color: "#687872" });

  const pageNumber = Number.isFinite(Number(pagination.page)) ? Number(pagination.page) : 1;
  const pageCount = Number.isFinite(Number(pagination.pageCount)) ? Number(pagination.pageCount) : 1;
  text(doc, `Page ${pageNumber} / ${pageCount}`, layout.pageWidth - layout.marginRight, footerTop + 3.8, {
    size: 7,
    color: "#687872",
    textOptions: { align: "right" }
  });
}

export function addSectionTitleV1(doc, layout, title) {
  ensurePdfSpaceV1(doc, layout, 14, { sectionTitle: title });
  text(doc, title, layout.x, layout.y, {
    size: PdfReportThemeV1.typography.sectionTitle,
    style: "bold",
    color: PdfReportThemeV1.colors.dark
  });
  layout.y += 2.3;
  doc.setFillColor(PdfReportThemeV1.colors.primary);
  doc.roundedRect(layout.x, layout.y, 28, 0.65, 0.3, 0.3, "F");
  layout.y += 5.5;
  return 8;
}

export function addInfoCardV1(doc, x, y, width, cardData = {}) {
  const title = cardData.title || "Information";
  const lines = Array.isArray(cardData.lines) ? cardData.lines : [];
  const lineHeight = 5;
  const bodyHeight = Math.max(20, lines.length * lineHeight + 8);

  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.setFillColor(PdfReportThemeV1.colors.white);
  doc.roundedRect(x, y, width, bodyHeight, 2, 2, "FD");
  text(doc, title, x + 4, y + 5.5, { style: "bold", size: 10, color: PdfReportThemeV1.colors.dark });

  let cursorY = y + 10;
  lines.forEach((lineValue) => {
    text(doc, lineValue, x + 4, cursorY, { size: 9 });
    cursorY += lineHeight;
  });

  return bodyHeight;
}

export function addMetricCardV1(doc, x, y, width, metric) {
  const h = 20;
  const label = String(metric?.label || "Metric");
  const value = String(metric?.value || "-");
  const valueFontSize = value.length > 30 ? 8.8 : 11;
  const valueLines = wrapText(doc, value, width - 6);
  doc.setFillColor(PdfReportThemeV1.colors.background);
  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.roundedRect(x, y, width, h, 2, 2, "FD");
  text(doc, label, x + 3, y + 6, { size: 7.5, color: "#61716C" });
  text(doc, valueLines, x + 3, y + 11.8, { size: valueFontSize, style: "bold", color: PdfReportThemeV1.colors.dark });
  return h;
}

function addSummaryCardV1(doc, x, y, width, height, item = {}) {
  const label = String(item?.label || "-").trim() || "-";
  const value = String(item?.value || "-").trim() || "-";
  const isLong = value.length > 26;
  const valueSize = isLong ? 9.5 : 12.5;

  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.setFillColor("#F7FAF8");
  doc.roundedRect(x, y, width, height, 3, 3, "FD");

  text(doc, label, x + 4, y + 6.2, {
    size: 7.5,
    style: "normal",
    color: "#61716C"
  });

  const valueLines = wrapText(doc, value, width - 8);
  text(doc, valueLines, x + 4, y + 11.5, {
    size: valueSize,
    style: "bold",
    color: "#123D32"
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
  doc.setFillColor("#FFFFFF");
  doc.roundedRect(x, y, width, cardHeight, 3, 3, "FD");

  text(doc, title, x + 5, y + 6.5, { size: 11, style: "bold", color: "#123D32" });
  line(doc, x + 5, y + 9.2, x + width - 5, y + 9.2, "#DCE5E1");

  let currentY = bodyTop + 3;
  rows.forEach((row) => {
    const label = String(row?.label || "-");
    const value = String(row?.value || "-");
    const valueLines = wrapText(doc, value, paddedWidth - labelWidth - 3);

    text(doc, label, x + 5, currentY, { size: 8.5, color: "#61716C" });
    text(doc, valueLines, x + 5 + labelWidth + 3, currentY, {
      size: 8.5,
      style: "bold",
      color: "#17251F"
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
  doc.setFillColor("#FFF4ED");
  doc.setDrawColor("#F79009");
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
  doc.setDrawColor("#0C8F79");
  doc.setLineWidth(0.45);
  doc.circle(centerX, centerY, radius, "S");
  doc.setLineWidth(0.22);
  doc.circle(centerX, centerY, innerRadius, "S");
  doc.setLineWidth(0.2);

  text(doc, "SCTD", centerX, centerY - 1.3, {
    size: 6.8,
    style: "bold",
    color: "#0C8F79",
    textOptions: { align: "center" }
  });
  text(doc, "INDUSTRIES", centerX, centerY + 1.9, {
    size: 4.9,
    style: "bold",
    color: "#0C8F79",
    textOptions: { align: "center" }
  });
}

function drawGenericCompanySignatureV1(doc, x, y, width, yBottom) {
  const signTopY = y + 9.5;
  text(doc, "SCTD INDUSTRIES", x, y + 3.8, {
    size: 7.2,
    style: "bold",
    color: "#123D32"
  });
  text(doc, "Signature generique", x, y + 7.2, {
    size: 6.2,
    style: "italic",
    color: "#52645E"
  });

  doc.setDrawColor("#123D32");
  doc.setLineWidth(0.35);
  doc.line(x + 0.2, signTopY, x + Math.max(4.4, width * 0.20), signTopY + 1.4);
  doc.line(x + Math.max(4.4, width * 0.20), signTopY + 1.4, x + Math.max(7.8, width * 0.35), signTopY - 0.7);
  doc.line(x + Math.max(7.8, width * 0.35), signTopY - 0.7, x + Math.max(11, width * 0.52), signTopY + 2.1);
  doc.line(x + Math.max(11, width * 0.52), signTopY + 2.1, x + Math.max(14.5, width * 0.73), signTopY + 0.3);
  doc.line(x + Math.max(14.5, width * 0.73), signTopY + 0.3, x + Math.max(17.8, width * 0.92), signTopY + 1.2);
  doc.setLineWidth(0.2);

  text(doc, `Validation entreprise le ${formatDateFrV1(new Date())}`, x, yBottom, {
    size: 5.8,
    color: "#61716C"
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

function drawTableHeaderV1(doc, x, y, width, columns) {
  const tableFontFamily = PdfReportThemeV1.typography.tableFontFamily || PdfReportThemeV1.typography.fontFamily || "helvetica";
  const headerHeight = 8.8;
  doc.setFillColor(PdfReportThemeV1.colors.background);
  doc.rect(x, y, width, headerHeight, "F");
  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.rect(x, y, width, headerHeight);
  let currentX = x;
  columns.forEach((col) => {
    const align = col.align || "left";
    const labelX = align === "right"
      ? currentX + col.width - 1.5
      : align === "center"
        ? currentX + (col.width / 2)
        : currentX + 1.5;

    text(doc, col.label, labelX, y + 5.5, {
      size: 8,
      style: "bold",
      fontFamily: tableFontFamily,
      textOptions: { align }
    });
    currentX += col.width;
    line(doc, currentX, y, currentX, y + headerHeight, PdfReportThemeV1.colors.border);
  });
}

export function addTableV1(doc, layout, tableConfig = {}) {
  const columns = tableConfig.columns || [];
  const rows = tableConfig.rows || [];
  const rowMinHeight = tableConfig.rowHeight || 7;
  const title = tableConfig.title || "";
  const topOffsetAfterPageBreak = Number(tableConfig.topOffsetAfterPageBreak || 0);

  if (title) {
    addSectionTitleV1(doc, layout, title);
  }

  const tableWidth = layout.contentWidth;
  const totalDefined = columns.reduce((sum, column) => sum + Number(column.width || 0), 0) || 1;
  const normalizedColumns = columns.map((column) => ({
    ...column,
    width: (Number(column.width || 0) / totalDefined) * tableWidth
  }));

  ensurePdfSpaceV1(doc, layout, 12, { sectionTitle: title || "Tableau" });
  drawTableHeaderV1(doc, layout.x, layout.y, tableWidth, normalizedColumns);
  layout.y += 8.8;

  const cellPaddingX = 1.5;
  const cellLineHeight = 4.1;
  const tableFontFamily = PdfReportThemeV1.typography.tableFontFamily || PdfReportThemeV1.typography.fontFamily || "helvetica";

  rows.forEach((row, index) => {
    const wrappedByCol = normalizedColumns.map((column) => {
      const value = sanitizePdfTextValueV1(row[column.key], "-");
      if (column.noWrap === true) {
        const maxChars = Number(column.maxChars || 0);
        if (maxChars > 0 && value.length > maxChars) {
          return [`${value.slice(0, maxChars - 1)}...`];
        }
        return [value];
      }
      return wrapText(doc, value, column.width - (cellPaddingX * 2));
    });
    const rowHeight = Math.max(rowMinHeight, Math.max(...wrappedByCol.map((lines) => Math.max(1, lines.length) * cellLineHeight + 2.4)));

    const willBreak = ensurePdfSpaceV1(doc, layout, rowHeight + 1, { sectionTitle: title || "Tableau" });
    if (willBreak) {
      drawTableHeaderV1(doc, layout.x, layout.y, tableWidth, normalizedColumns);
      layout.y += 8.8;
      if (topOffsetAfterPageBreak > 0) {
        layout.y += topOffsetAfterPageBreak;
      }
    }

    if (index % 2 === 0) {
      doc.setFillColor("#FAFCFB");
      doc.rect(layout.x, layout.y, tableWidth, rowHeight, "F");
    }

    doc.setDrawColor(PdfReportThemeV1.colors.border);
    doc.rect(layout.x, layout.y, tableWidth, rowHeight);

    let cellX = layout.x;
    wrappedByCol.forEach((cellLines, colIndex) => {
      const column = normalizedColumns[colIndex];
      const align = column.align || "left";
      const textX = align === "right"
        ? cellX + column.width - cellPaddingX
        : align === "center"
          ? cellX + (column.width / 2)
          : cellX + cellPaddingX;

      cellLines.forEach((lineValue, lineIndex) => {
        text(doc, lineValue, textX, layout.y + 4.2 + (lineIndex * cellLineHeight), {
          size: 8.4,
          fontFamily: tableFontFamily,
          textOptions: { align }
        });
      });

      cellX += normalizedColumns[colIndex].width;
      line(doc, cellX, layout.y, cellX, layout.y + rowHeight, PdfReportThemeV1.colors.border);
    });

    layout.y += rowHeight;
  });

  layout.y += PdfReportThemeV1.spacing.md;
}

export async function renderPdfCoverV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const branding = reportData.branding;
  const client = reportData.client;
  const project = reportData.project;

  text(doc, "Etude photovoltaïque", layout.pageWidth / 2, layout.y + 20, {
    size: 26,
    style: "bold",
    color: PdfReportThemeV1.colors.dark,
    textOptions: { align: "center" }
  });

  await addImageContainV1(doc, branding.logoUrl, layout.pageWidth / 2 - 25, layout.y + 28, 50, 20);
  text(doc, "SCTD INDUSTRIES", layout.pageWidth / 2, layout.y + 56, {
    size: 11,
    textOptions: { align: "center" }
  });

  const imageY = layout.y + 66;
  const imageHeight = 95;
  if (reportData.layout.studyImage) {
    await addImageContainV1(doc, reportData.layout.studyImage, layout.marginLeft, imageY, layout.contentWidth, imageHeight);
  } else {
    doc.setDrawColor(PdfReportThemeV1.colors.border);
    doc.rect(layout.marginLeft, imageY, layout.contentWidth, imageHeight);
    text(doc, "Image d'implantation non disponible", layout.pageWidth / 2, imageY + 48, {
      size: 11,
      color: PdfReportThemeV1.colors.muted,
      textOptions: { align: "center" }
    });
  }

  const infoY = imageY + imageHeight + 10;
  const cardHeight = addInfoCardV1(doc, layout.marginLeft, infoY, layout.contentWidth, {
    title: "Cartouche projet",
    lines: [
      `Client : ${client.fullName}`,
      `Adresse : ${client.fullAddress}`,
      `Reference : ${project.reference}`,
      `Date : ${project.date}`,
      `Puissance proposee : ${formatNumberFrV1(project.installedPowerKwp, 2)} kWc`,
      `Nombre de panneaux : ${formatNumberFrV1(project.panelCount, 0)}`,
      `Onduleur : ${project.inverterModel}`,
      `Batterie : ${project.batteryLabel}`
    ]
  });

  layout.y = infoY + cardHeight + PdfReportThemeV1.spacing.md;
}

export async function renderPdfCompanyPresentationSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  const branding = reportData.branding || {};
  const project = reportData.project || {};

  addSectionTitleV1(doc, layout, "Presentation societe");

  const blockHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: branding.companyName || "SCTD INDUSTRIES",
    lines: [
      `Site web : ${displayOrV1(branding.website, "www.installationpanneausolaire.fr")}`,
      `Telephone : ${displayOrV1(branding.phone, "04 84 80 01 28")}`,
      `Email : ${displayOrV1(branding.email, "sctd.pro@gmail.com")}`,
      `Adresse : ${displayOrV1(branding.address, "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny")}`,
      `Reference projet : ${displayOrV1(project.reference, "-")}`,
      `Date : ${displayOrV1(project.date, formatDateFrV1(new Date()))}`
    ]
  });

  layout.y += blockHeight + PdfReportThemeV1.spacing.md;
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
      value: Number(project.installedPowerKwp) > 0 ? `${formatNumberFrV1(project.installedPowerKwp, 2)} kWc` : "A calculer"
    },
    {
      label: "Nombre de panneaux",
      value: Number(project.panelCount) > 0 ? formatNumberFrV1(project.panelCount, 0) : "Aucun panneau"
    },
    {
      label: "Production annuelle",
      value: Number(production.annualProductionKwh) > 0 ? `${formatNumberFrV1(production.annualProductionKwh, 0)} kWh/an` : "A calculer"
    },
    {
      label: "Economies annuelles",
      value: Number(finance.annualSavingEuro) > 0 ? formatCurrencyFrV1(finance.annualSavingEuro) : "A calculer"
    },
    {
      label: "Autoconsommation",
      value: Number(production.autoconsumptionRatePercent) > 0 ? formatPercentFrV1(production.autoconsumptionRatePercent, 1) : "A calculer"
    },
    {
      label: "Retour sur investissement",
      value: Number(finance.simplePaybackYears) > 0 ? `${formatNumberFrV1(finance.simplePaybackYears, 1)} ans` : "A calculer"
    },
    {
      label: "Type d'installation",
      value: displayOrV1(project.installationType, "Non renseigne")
    },
    {
      label: "Batterie",
      value: displayOrV1(project.batteryLabel, "Sans batterie")
    }
  ];

  addSummaryGridV1(doc, layout, summaryItems);

  addInfoGridV1(
    doc,
    layout,
    "Client",
    [
      { label: "Nom", value: displayOrV1(reportData.client.fullName, "Client non renseigne") },
      { label: "Telephone", value: displayOrV1(reportData.client.phone, "Non renseigne") },
      { label: "Email", value: displayOrV1(reportData.client.email, "Non renseigne") },
      { label: "Adresse", value: displayOrV1(reportData.client.fullAddress, "Adresse non renseignee") }
    ],
    "Projet",
    [
      { label: "Reference", value: displayOrV1(project.reference, "Non renseigne") },
      { label: "Date", value: displayOrV1(project.date, "Non renseignee") },
      { label: "Offre", value: displayOrV1(project.offerName, "Non renseignee") },
      { label: "Raccordement", value: displayOrV1(project.gridConnectionType, "Non renseigne") },
      { label: "Orientation", value: displayOrV1(project.orientation, "Non renseignee") },
      { label: "Pente", value: displayOrV1(project.slope, "Non renseignee") }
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
  addSectionTitleV1(doc, layout, "Implantation photovoltaïque");

  const imageBlockHeight = 120;
  ensurePdfSpaceV1(doc, layout, imageBlockHeight + 12, { sectionTitle: "Implantation photovoltaïque" });
  if (reportData.layout.studyImage) {
    await addImageContainV1(doc, reportData.layout.studyImage, layout.x, layout.y, layout.contentWidth, imageBlockHeight);
  } else {
    doc.rect(layout.x, layout.y, layout.contentWidth, imageBlockHeight);
    text(doc, "Image d'implantation non disponible", layout.pageWidth / 2, layout.y + 60, {
      textOptions: { align: "center" },
      color: PdfReportThemeV1.colors.muted
    });
  }
  layout.y += imageBlockHeight + PdfReportThemeV1.spacing.md;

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

export async function renderPdfProductionSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Etude de production - Synthese");

  addFourMetricGridV1(doc, layout, [
    { label: "Production annuelle", value: `${formatNumberFrV1(reportData.production.annualProductionKwh, 0)} kWh/an` },
    { label: "Puissance", value: `${formatNumberFrV1(reportData.production.installedPowerKwp, 2)} kWc` },
    { label: "Productible", value: `${formatNumberFrV1(reportData.production.specificYield, 0)} kWh/kWc` },
    { label: "Autoconsommation", value: formatPercentFrV1(reportData.production.autoconsumptionRatePercent) }
  ]);

  ensurePdfSpaceV1(doc, layout, 84, { sectionTitle: "Etude de production - Synthese" });
  const used = drawMonthlyBarsV1(doc, layout, reportData.production.monthlyProductionKwh);
  layout.y += used + PdfReportThemeV1.spacing.md;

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
    { label: "Retour simple", value: `${formatNumberFrV1(reportData.finance.simplePaybackYears, 1)} ans` },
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
    topOffsetAfterPageBreak: 3.2,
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

  ensurePdfSpaceV1(doc, layout, 70, { sectionTitle: "Devis" });
  const totalsBoxWidth = Math.min(86, layout.contentWidth * 0.46);
  const totalsBoxX = layout.x + layout.contentWidth - totalsBoxWidth;
  const totalsBoxY = layout.y;
  const totalsRows = [
    ["Total HT", formatCurrencyFrV1(reportData.quotation.totals.totalHt)],
    ["TVA", formatCurrencyFrV1(reportData.quotation.totals.totalVat)],
    ["Total TTC", formatCurrencyFrV1(reportData.quotation.totals.totalTtc)],
    ["Net a payer", formatCurrencyFrV1(reportData.quotation.totals.netPayableTtc)],
    ["Acompte 30%", formatCurrencyFrV1(reportData.quotation.payment.deposit30)],
    ["Acompte 50%", formatCurrencyFrV1(reportData.quotation.payment.deposit50)],
    ["Solde 20%", formatCurrencyFrV1(reportData.quotation.payment.deposit20)]
  ];

  const leftPaymentLines = [
    "Conditions de paiement",
    `Acompte 30% a la commande: ${formatCurrencyFrV1(reportData.quotation.payment.deposit30)}`,
    `Acompte 50% a la livraison: ${formatCurrencyFrV1(reportData.quotation.payment.deposit50)}`,
    `Solde 20% a la reception: ${formatCurrencyFrV1(reportData.quotation.payment.deposit20)}`,
    "Reglement par virement ou cheque.",
    "Validite du devis: 30 jours sauf mention contraire."
  ];

  const gap = 6;
  const leftBoxWidth = Math.max(66, layout.contentWidth - totalsBoxWidth - gap);
  const leftBoxX = layout.x;
  const leftBoxY = layout.y;

  const rowHeight = 5.4;
  const totalsBoxHeight = 9 + (totalsRows.length * rowHeight) + 4;
  const leftLineHeight = 4.7;
  const leftBoxHeight = 10 + (leftPaymentLines.length * leftLineHeight) + 4;
  const alignedBoxHeight = Math.max(totalsBoxHeight, leftBoxHeight);

  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.setFillColor("#FFFFFF");
  doc.roundedRect(leftBoxX, leftBoxY, leftBoxWidth, alignedBoxHeight, 2, 2, "FD");
  doc.setFillColor(PdfReportThemeV1.colors.background);
  doc.rect(leftBoxX, leftBoxY, leftBoxWidth, 8, "F");

  text(doc, "Conditions commerciales", leftBoxX + 3, leftBoxY + 5.2, {
    size: 9,
    style: "bold",
    fontFamily: PdfReportThemeV1.typography.tableFontFamily
  });

  let leftY = leftBoxY + 12;
  leftPaymentLines.forEach((lineLabel, index) => {
    text(doc, lineLabel, leftBoxX + 3, leftY, {
      size: index === 0 ? 8.4 : 8.1,
      style: index === 0 ? "bold" : "normal",
      fontFamily: PdfReportThemeV1.typography.tableFontFamily
    });
    leftY += leftLineHeight;
  });

  const totalsBoxAlignedX = leftBoxX + leftBoxWidth + gap;
  doc.setDrawColor(PdfReportThemeV1.colors.border);
  doc.setFillColor("#FFFFFF");
  doc.roundedRect(totalsBoxAlignedX, totalsBoxY, totalsBoxWidth, alignedBoxHeight, 2, 2, "FD");
  doc.setFillColor(PdfReportThemeV1.colors.background);
  doc.rect(totalsBoxAlignedX, totalsBoxY, totalsBoxWidth, 8, "F");

  text(doc, "Synthese financiere", totalsBoxAlignedX + 3, totalsBoxY + 5.2, {
    size: 9,
    style: "bold",
    fontFamily: PdfReportThemeV1.typography.tableFontFamily
  });

  let totalsY = totalsBoxY + 12;
  totalsRows.forEach(([label, value], index) => {
    const isKeyLine = label === "Net a payer";
    text(doc, label, totalsBoxAlignedX + 3, totalsY, {
      size: isKeyLine ? 8.8 : 8.2,
      style: isKeyLine ? "bold" : "normal",
      fontFamily: PdfReportThemeV1.typography.tableFontFamily
    });
    text(doc, value, totalsBoxAlignedX + totalsBoxWidth - 3, totalsY, {
      size: isKeyLine ? 9.2 : 8.4,
      style: isKeyLine ? "bold" : "normal",
      fontFamily: PdfReportThemeV1.typography.tableFontFamily,
      textOptions: { align: "right" }
    });

    if (index < totalsRows.length - 1) {
      line(doc, totalsBoxAlignedX + 2, totalsY + 1.8, totalsBoxAlignedX + totalsBoxWidth - 2, totalsY + 1.8, "#E6ECE8");
    }
    totalsY += rowHeight;
  });

  layout.y += alignedBoxHeight + 7;

  ensurePdfSpaceV1(doc, layout, 38, { sectionTitle: "Devis" });
  const signatureGap = 8;
  const signatureWidth = (layout.contentWidth - signatureGap) / 2;
  const signatureY = layout.y;
  const signatureHeight = addSignatureBoxV1(doc, layout.x, signatureY, signatureWidth, "Signature client");
  const companySignatureX = layout.x + signatureWidth + signatureGap;
  addSignatureBoxV1(doc, companySignatureX, signatureY, signatureWidth, "Signature SCTD");
  addCompanyStampAndSignatureV1(doc, companySignatureX, signatureY, signatureWidth, signatureHeight);
  layout.y += signatureHeight + 7;

  ensurePdfSpaceV1(doc, layout, 34, { sectionTitle: "Devis" });
  const warrantyLines = [
    `Garantie panneaux: ${reportData.warranties.panneaux}`,
    `Garantie performance: ${reportData.warranties.performance}`,
    `Garantie onduleur: ${reportData.warranties.onduleur}`,
    `Garantie batterie: ${reportData.warranties.batterie}`,
    `Garantie pose: ${reportData.warranties.pose}`,
    `Assistance: ${reportData.warranties.assistance}`
  ];
  const warrantyCardHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Garanties et assistance",
    lines: warrantyLines
  });
  layout.y += warrantyCardHeight + PdfReportThemeV1.spacing.sm;
}

export async function renderPdfElectricalDiagramSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Schema unifilaire photovoltaique");

  ensurePdfSpaceV1(doc, layout, 28, {
    sectionTitle: "Schema unifilaire photovoltaique",
    orientation: "portrait"
  });
  const clientIdentityHeight = addInfoCardV1(doc, layout.x, layout.y, layout.contentWidth, {
    title: "Identification client",
    lines: [
      `Client: ${reportData.client.fullName}`,
      `Adresse postale: ${reportData.client.fullAddress}`,
      `Reference dossier: ${reportData.project.reference}`
    ]
  });
  layout.y += clientIdentityHeight + PdfReportThemeV1.spacing.sm;

  const targetHeight = layout.pageHeight - layout.marginTop - layout.marginBottom - layout.headerHeight - layout.footerHeight - 34;
  ensurePdfSpaceV1(doc, layout, targetHeight, {
    sectionTitle: "Schema unifilaire photovoltaique",
    orientation: "portrait"
  });

  if (reportData.electricalDiagram.pngDataUrl) {
    await addImageContainV1(doc, reportData.electricalDiagram.pngDataUrl, layout.x, layout.y, layout.contentWidth, targetHeight - 30);
  } else {
    doc.rect(layout.x, layout.y, layout.contentWidth, targetHeight - 30);
    text(doc, "Schema unifilaire indisponible - information a completer", layout.pageWidth / 2, layout.y + 45, {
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
  for (let i = 0; i < allItems.length; i += 2) {
    ensurePdfSpaceV1(doc, layout, 50, { sectionTitle: "Materiels selectionnes" });
    const left = allItems[i];
    const right = allItems[i + 1] || null;

    addInfoCardV1(doc, layout.x, layout.y, cardWidth, {
      title: `${left.title} (${left.familyName})`,
      lines: [
        `Reference: ${left.reference}`,
        `Quantite: ${formatNumberFrV1(left.quantity, 0)}`,
        `Caracteristiques: ${left.characteristics}`,
        `Garantie: ${left.warranty}`
      ]
    });

    if (right) {
      addInfoCardV1(doc, layout.x + cardWidth + 8, layout.y, cardWidth, {
        title: `${right.title} (${right.familyName})`,
        lines: [
          `Reference: ${right.reference}`,
          `Quantite: ${formatNumberFrV1(right.quantity, 0)}`,
          `Caracteristiques: ${right.characteristics}`,
          `Garantie: ${right.warranty}`
        ]
      });
    }

    layout.y += 44;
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

export async function renderPdfTermsSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Conditions generales");

  const blocks = String(reportData.terms.cgvText || "").split(/\n\n+/).filter(Boolean);
  blocks.forEach((block) => {
    const lines = wrapText(doc, block, layout.contentWidth);
    const required = lines.length * 4 + 6;
    ensurePdfSpaceV1(doc, layout, required, { sectionTitle: "Conditions generales" });
    doc.text(lines, layout.x, layout.y + 4);
    layout.y += required;
  });
}

export async function renderPdfResourcesSectionV1(pdfContext, reportData) {
  const { doc, layout } = pdfContext;
  addSectionTitleV1(doc, layout, "Ressources et documents utiles");

  const intro = [
    "Cette page centralise les documents supplementaires utiles au client pour completer le devis.",
    "Les liens publics et les PDF internes du catalogue sont repertories ci-dessous."
  ];
  intro.forEach((line) => {
    ensurePdfSpaceV1(doc, layout, 7, { sectionTitle: "Ressources et documents utiles" });
    text(doc, line, layout.x, layout.y + 4);
    layout.y += 5.2;
  });

  const resources = Array.isArray(reportData?.terms?.resourceDocuments)
    ? reportData.terms.resourceDocuments
    : [];

  if (!resources.length) {
    ensurePdfSpaceV1(doc, layout, 14, { sectionTitle: "Ressources et documents utiles" });
    text(doc, "Aucun document supplementaire selectionne pour ce dossier.", layout.x, layout.y + 5);
    layout.y += 10;
    return;
  }

  resources.forEach((resource, index) => {
    ensurePdfSpaceV1(doc, layout, 17, { sectionTitle: "Ressources et documents utiles" });
    doc.setFont("helvetica", "bold");
    text(doc, `${index + 1}. ${String(resource?.title || "Document utile")}`, layout.x, layout.y + 4);
    doc.setFont("helvetica", "normal");
    const details = [
      `Type: ${String(resource?.resourceType || "document")}`,
      String(resource?.description || ""),
      resource?.publicUrl ? `Lien public: ${compactUrlForPdfV1(resource.publicUrl)}` : "Lien public: non renseigne",
      resource?.fileUrl ? `PDF interne: ${compactUrlForPdfV1(resource.fileUrl)}` : "PDF interne: non importe"
    ].filter(Boolean);
    details.forEach((line) => {
      const wrapped = wrapText(doc, line, layout.contentWidth - 4);
      ensurePdfSpaceV1(doc, layout, wrapped.length * 3.5 + 2, { sectionTitle: "Ressources et documents utiles" });
      doc.text(wrapped, layout.x + 2, layout.y + 4);
      layout.y += wrapped.length * 3.5 + 0.8;
    });
    layout.y += 1.6;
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
