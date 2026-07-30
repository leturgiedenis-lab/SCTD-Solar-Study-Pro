import { drawSctdPdfCardV1 } from "./SCTDPdfCard.js";

export function drawSctdPdfInfoCardV1(doc, x, y, width, cardData, theme, text) {
  const lines = Array.isArray(cardData?.lines) ? cardData.lines : [];
  const lineHeight = 5;
  const bodyHeight = Math.max(20, lines.length * lineHeight + 8);
  drawSctdPdfCardV1(doc, x, y, width, bodyHeight, theme);
  text(doc, cardData?.title || "Information", x + 4, y + 5.5, { style: "bold", size: 10, color: theme.colors.dark });
  let cursorY = y + 10;
  lines.forEach((lineValue) => {
    text(doc, lineValue, x + 4, cursorY, { size: 9 });
    cursorY += lineHeight;
  });
  return bodyHeight;
}
