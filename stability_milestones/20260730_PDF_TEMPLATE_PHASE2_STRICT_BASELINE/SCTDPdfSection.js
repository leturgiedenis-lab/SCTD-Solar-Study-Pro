export function drawSctdPdfSectionTitleV1(context = {}) {
  const doc = context.doc;
  const layout = context.layout;
  const theme = context.theme;
  const text = context.text;
  const ensureSpace = context.ensureSpace;
  const title = String(context.title || "Section");

  ensureSpace(doc, layout, 14, { sectionTitle: title });
  text(doc, title, layout.x, layout.y, {
    size: theme.typography.sectionTitle,
    style: "bold",
    color: theme.colors.dark
  });
  layout.y += 2.3;
  doc.setFillColor(theme.colors.primary);
  doc.roundedRect(layout.x, layout.y, 28, 0.65, 0.3, 0.3, "F");
  layout.y += 5.5;
  return 8;
}
