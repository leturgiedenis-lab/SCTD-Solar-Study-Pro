import { SCTD_PDF_TOKENS } from "./SCTDPdfTokens.js";

function normalizePdfTextGlyphs(value) {
  return String(value ?? "")
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function toFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function formatNullable(value, fallback = SCTD_PDF_TOKENS.fallback.notProvided) {
  const text = normalizePdfTextGlyphs(value);
  return text || fallback;
}

export function formatCurrencyFr(value) {
  const formatted = new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR"
  }).format(toFiniteNumber(value, 0));
  return normalizePdfTextGlyphs(formatted);
}

export function formatPercentFr(value, digits = 1) {
  return normalizePdfTextGlyphs(`${formatNumberFr(value, digits)} %`);
}

export function formatNumberFr(value, digits = 0) {
  const formatted = new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(toFiniteNumber(value, 0));
  return normalizePdfTextGlyphs(formatted);
}

export function formatDateFr(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    return SCTD_PDF_TOKENS.fallback.notProvided;
  }
  return normalizePdfTextGlyphs(date.toLocaleDateString("fr-FR"));
}

export function formatPowerKwc(value, digits = 2) {
  return `${formatNumberFr(value, digits)} kWc`;
}

export function formatEnergyKwh(value, digits = 0) {
  return `${formatNumberFr(value, digits)} kWh/an`;
}

export function formatBatteryKwh(value, digits = 2) {
  return `${formatNumberFr(value, digits)} kWh`;
}

export function formatYears(value, digits = 1) {
  return `${formatNumberFr(value, digits)} ans`;
}

export function sanitizePdfText(value, fallback = "") {
  const normalized = normalizePdfTextGlyphs(value);
  return normalized || String(fallback ?? "");
}
