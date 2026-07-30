export function drawSctdPdfCardV1(doc, x, y, width, height, theme) {
  doc.setDrawColor(theme.colors.border);
  doc.setFillColor(theme.colors.white);
  doc.roundedRect(x, y, width, height, 2, 2, "FD");
}
