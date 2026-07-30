import { SCTD_PDF_TOKENS } from "./SCTDPdfTokens.js";
import { sanitizePdfText } from "./SCTDPdfFormatters.js";

export function getSctdPdfTableDefaultsV1() {
  return {
    repeatHeader: true,
    avoidRowSplit: true,
    compact: false,
    rowHeight: 7
  };
}

function drawHeader(doc, x, y, width, columns, ctx) {
  const { text, line, theme } = ctx;
  const headerHeight = theme.spacing.md + theme.spacing.xs;
  const cellPaddingX = theme.spacing.xs - 0.5;

  doc.setFillColor(theme.colors.background);
  doc.rect(x, y, width, headerHeight, "F");
  doc.setDrawColor(theme.colors.border);
  doc.rect(x, y, width, headerHeight);

  let currentX = x;
  columns.forEach((col) => {
    const align = col.align || "left";
    const labelX = align === "right"
      ? currentX + col.width - cellPaddingX
      : align === "center"
        ? currentX + (col.width / 2)
        : currentX + cellPaddingX;

    text(doc, col.label, labelX, y + (headerHeight - 3.2), {
      size: theme.typography.small,
      style: "bold",
      fontFamily: theme.typography.tableFontFamily,
      textOptions: { align }
    });

    currentX += col.width;
    line(doc, currentX, y, currentX, y + headerHeight, theme.colors.border);
  });

  return headerHeight;
}

export function drawSctdPdfTableV1(doc, layout, tableConfig, ctx) {
  const defaults = getSctdPdfTableDefaultsV1();
  const config = { ...defaults, ...(tableConfig || {}) };
  const columns = Array.isArray(config.columns) ? config.columns : [];
  const rows = Array.isArray(config.rows) ? config.rows : [];

  const tableWidth = layout.contentWidth;
  const totalDefined = columns.reduce((sum, column) => sum + Number(column.width || 0), 0) || 1;
  const normalizedColumns = columns.map((column) => ({
    ...column,
    width: (Number(column.width || 0) / totalDefined) * tableWidth
  }));

  const rowMinHeight = Number(config.rowHeight || defaults.rowHeight);
  const cellPaddingX = ctx.theme.spacing.xs - 0.5;
  const cellLineHeight = ctx.theme.spacing.sm + 0.1;

  ctx.ensureSpace(doc, layout, ctx.theme.spacing.lg + ctx.theme.spacing.xs, { sectionTitle: config.title || "Tableau" });
  const headerHeight = drawHeader(doc, layout.x, layout.y, tableWidth, normalizedColumns, ctx);
  layout.y += headerHeight;

  rows.forEach((row, index) => {
    const wrappedByCol = normalizedColumns.map((column) => {
      const value = sanitizePdfText(row[column.key], "-");
      if (column.noWrap === true) {
        const maxChars = Number(column.maxChars || 0);
        if (maxChars > 0 && value.length > maxChars) {
          return [`${value.slice(0, maxChars - 1)}...`];
        }
        return [value];
      }
      return ctx.wrapText(doc, value, column.width - (cellPaddingX * 2));
    });

    const rowHeight = Math.max(
      rowMinHeight,
      Math.max(...wrappedByCol.map((lines) => Math.max(1, lines.length) * cellLineHeight + ctx.theme.spacing.sm))
    );

    const willBreak = ctx.ensureSpace(doc, layout, rowHeight + 1, { sectionTitle: config.title || "Tableau" });
    if (willBreak && config.repeatHeader) {
      const repeatedHeaderHeight = drawHeader(doc, layout.x, layout.y, tableWidth, normalizedColumns, ctx);
      layout.y += repeatedHeaderHeight;
    }

    if (index % 2 === 0) {
      doc.setFillColor(SCTD_PDF_TOKENS.colors.surfaceAlt);
      doc.rect(layout.x, layout.y, tableWidth, rowHeight, "F");
    }

    doc.setDrawColor(ctx.theme.colors.border);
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
        ctx.text(doc, lineValue, textX, layout.y + (ctx.theme.spacing.sm) + (lineIndex * cellLineHeight), {
          size: ctx.theme.typography.small,
          fontFamily: ctx.theme.typography.tableFontFamily,
          textOptions: { align }
        });
      });

      cellX += column.width;
      ctx.line(doc, cellX, layout.y, cellX, layout.y + rowHeight, ctx.theme.colors.border);
    });

    layout.y += rowHeight;
  });

  layout.y += ctx.theme.spacing.md;
}
