import { drawSctdPdfCardV1 } from "./SCTDPdfCard.js";

export function drawSctdPdfInfoCardV1(doc, x, y, width, cardData, theme, text) {
  const lines = Array.isArray(cardData?.lines) ? cardData.lines : [];
  const lineHeight = 4.8;
  const headerHeight = 8;
  const bodyHeight = Math.max(24, lines.length * lineHeight + headerHeight + 6);
  drawSctdPdfCardV1(doc, x, y, width, bodyHeight, theme);
  doc.setFillColor(theme.colors.background);
  doc.rect(x, y, width, headerHeight, "F");
  text(doc, cardData?.title || "Information", x + 4, y + 5.3, {
    style: "bold",
    size: theme.typography.subsectionTitle,
    color: theme.colors.dark
  });
  let cursorY = y + headerHeight + 4;
  lines.forEach((lineValue) => {
    text(doc, lineValue, x + 4, cursorY, { size: theme.typography.body });
    cursorY += lineHeight;
  });
  return bodyHeight;
}
