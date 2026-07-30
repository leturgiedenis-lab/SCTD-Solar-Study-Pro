import { formatDateFr, sanitizePdfText } from "./SCTDPdfFormatters.js";
import { resolveCompanyName } from "./SCTDPdfAssets.js";

export function drawSctdPdfFooterV1(context = {}) {
  const doc = context.doc;
  const layout = context.layout;
  const text = context.text;
  const line = context.line;
  const theme = context.theme;
  const meta = context.meta || {};
  const pagination = context.pagination || {};

  const footerTop = layout.pageHeight - layout.marginBottom - layout.footerHeight;
  line(doc, layout.marginLeft, footerTop, layout.pageWidth - layout.marginRight, footerTop, theme.colors.border);

  const companyName = resolveCompanyName(meta);
  const documentType = sanitizePdfText(meta.documentType, "Etude photovoltaique");
  const companyPhone = sanitizePdfText(meta.phone, "04 84 80 01 28");
  const companyEmail = sanitizePdfText(meta.email, "sctd.pro@gmail.com");
  const companyAddress = sanitizePdfText(meta.address, "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny");
  const templateVersion = sanitizePdfText(meta.templateVersion, "1.1.0 Premium");
  const dateLabel = formatDateFr(meta.date || new Date());

  text(doc, `${companyName} - ${documentType} - ${dateLabel}`, layout.marginLeft, footerTop + 3.6, {
    size: 7,
    color: "#687872"
  });
  text(doc, `${companyAddress} - ${companyPhone} - ${companyEmail} - Template ${templateVersion}`, layout.marginLeft, footerTop + 7.1, {
    size: 6.2,
    color: "#687872"
  });

  const pageNumber = Number.isFinite(Number(pagination.page)) ? Number(pagination.page) : 1;
  const pageCount = Number.isFinite(Number(pagination.pageCount)) ? Number(pagination.pageCount) : 1;
  text(doc, `Page ${pageNumber} / ${pageCount}`, layout.pageWidth - layout.marginRight, footerTop + 5.3, {
    size: 7,
    color: "#687872",
    textOptions: { align: "right" }
  });
}
