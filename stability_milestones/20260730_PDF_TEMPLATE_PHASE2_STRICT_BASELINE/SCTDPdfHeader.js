import { resolveSctdLogoUrl } from "./SCTDPdfAssets.js";
import { sanitizePdfText } from "./SCTDPdfFormatters.js";

export async function drawSctdPdfHeaderV1(context = {}) {
  const doc = context.doc;
  const layout = context.layout;
  const theme = context.theme;
  const text = context.text;
  const line = context.line;
  const addImageContain = context.addImageContain;
  const sectionTitle = sanitizePdfText(context.sectionTitle, "Etude photovoltaique");
  const meta = context.meta || {};

  const y = layout.marginTop;
  const h = layout.headerHeight;
  doc.setFillColor("#FFFFFF");
  doc.rect(layout.marginLeft, y, layout.contentWidth, h, "F");
  line(doc, layout.marginLeft, y + h, layout.marginLeft + layout.contentWidth, y + h, theme.colors.primary);

  const logoUrl = resolveSctdLogoUrl(meta);
  if (logoUrl) {
    await addImageContain(doc, logoUrl, layout.marginLeft, y + 1.3, 24, 13);
  }

  text(doc, "SCTD INDUSTRIES", layout.marginLeft + 27, y + 5.2, {
    size: 10.5,
    style: "bold",
    color: theme.colors.dark
  });
  text(doc, sectionTitle, layout.marginLeft + 27, y + 9.8, {
    size: 7.8,
    color: "#52645E"
  });

  const rightX = layout.marginLeft + layout.contentWidth;
  text(doc, `Ref. ${sanitizePdfText(meta.reference, "-")}`, rightX, y + 5.2, {
    size: 7.8,
    textOptions: { align: "right" }
  });
  text(doc, sanitizePdfText(meta.clientName, "Client non renseigne"), rightX, y + 9.8, {
    size: 7.8,
    textOptions: { align: "right" }
  });

  layout.y = y + h + 5;
  return h + 5;
}
