import { sanitizePdfText } from "./SCTDPdfFormatters.js";

export const SCTD_DEFAULT_LOGO_PATH = "/assets/logo-officiel.jpg";

export function resolveSctdLogoUrl(meta = {}) {
  return sanitizePdfText(meta.logoUrl, SCTD_DEFAULT_LOGO_PATH);
}

export function resolveCompanyName(meta = {}) {
  return sanitizePdfText(meta.companyName, "SCTD INDUSTRIES");
}
