export function drawSctdPdfSectionTitleV1(context = {}) {
  const doc = context.doc;
  const layout = context.layout;
  const theme = context.theme;
  const text = context.text;
  const ensureSpace = context.ensureSpace;
  const title = String(context.title || "Section");

  ensureSpace(doc, layout, 16, { sectionTitle: title });
  text(doc, title, layout.x, layout.y, {
    size: theme.typography.sectionTitle,
    style: "bold",
    color: theme.colors.dark
  });
  layout.y += 2.6;
  doc.setFillColor(theme.colors.primary);
  doc.roundedRect(layout.x, layout.y, 34, 0.7, 0.35, 0.35, "F");
  layout.y += 6.4;
  return 9;
}
