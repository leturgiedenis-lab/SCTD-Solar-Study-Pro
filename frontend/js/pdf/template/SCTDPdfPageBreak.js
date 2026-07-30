export function ensureSctdPdfSpaceV1(doc, layout, requiredHeight, addPage) {
  const footerLimit = layout.pageHeight - layout.marginBottom - layout.footerHeight;
  if (layout.y + requiredHeight > footerLimit) {
    addPage();
    return true;
  }
  return false;
}
