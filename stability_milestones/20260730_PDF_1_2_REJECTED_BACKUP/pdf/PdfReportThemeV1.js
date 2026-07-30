import { SCTD_PDF_THEME } from "./template/SCTDPdfTheme.js?cb=20260730-pdf-template-v110";
import {
  formatCurrencyFr,
  formatDateFr,
  formatNumberFr,
  formatPercentFr
} from "./template/SCTDPdfFormatters.js?cb=20260730-pdf-template-v110";

export const PdfReportThemeV1 = SCTD_PDF_THEME;

export function formatCurrencyFrV1(value) {
  return formatCurrencyFr(value);
}

export function formatNumberFrV1(value, digits = 0) {
  return formatNumberFr(value, digits);
}

export function formatPercentFrV1(value, digits = 1) {
  return formatPercentFr(value, digits);
}

export function formatDateFrV1(value) {
  return formatDateFr(value);
}
