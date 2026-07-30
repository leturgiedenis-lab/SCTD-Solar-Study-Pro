import { drawSctdPdfCardV1 } from "./SCTDPdfCard.js";

export function drawSctdPdfMetricCardV1(doc, metric, x, y, width, theme, text) {
  const h = 24;
  const label = String(metric?.label || "-");
  const value = String(metric?.value || "-");
  const isLong = value.length > 26;
  const valueSize = isLong ? theme.typography.body : theme.typography.cardValuePt;
  const valueLines = doc.splitTextToSize(value, width - 6);

  drawSctdPdfCardV1(doc, x, y, width, h, theme);
  text(doc, label, x + 3, y + 6.2, {
    size: theme.typography.small,
    color: theme.colors.muted
  });
  text(doc, valueLines, x + 3, y + 12.2, {
    size: valueSize,
    style: "bold",
    color: theme.colors.dark
  });
  return h;
}
