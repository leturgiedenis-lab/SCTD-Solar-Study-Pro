import { drawSctdPdfCardV1 } from "./SCTDPdfCard.js";

export function drawSctdPdfMetricCardV1(doc, metric, x, y, width, theme, text) {
  const h = 20;
  drawSctdPdfCardV1(doc, x, y, width, h, theme);
  text(doc, String(metric?.label || "-"), x + 3, y + 6, { size: 7.5, color: "#61716C" });
  text(doc, String(metric?.value || "-"), x + 3, y + 11.8, { size: 11, style: "bold", color: theme.colors.dark });
  return h;
}
