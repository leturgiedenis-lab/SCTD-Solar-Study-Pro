import { sanitizeNullableText } from "./SctdPdfSanitizer.js";

function safeNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatCurrencyFr(value) {
  const parsed = safeNumber(value);
  if (parsed === null) {
    return "";
  }
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(parsed);
}

export function formatDateFr(value) {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return sanitizeNullableText(value, "");
  }
  return date.toLocaleDateString("fr-FR");
}

export function formatNumberFr(value, digits = 0) {
  const parsed = safeNumber(value);
  if (parsed === null) {
    return "";
  }
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(parsed);
}

export function formatPowerKwc(value) {
  const label = formatNumberFr(value, 2);
  return label ? `${label} kWc` : "";
}

export function formatEnergyKwh(value) {
  const label = formatNumberFr(value, 0);
  return label ? `${label} kWh` : "";
}

export function formatPercentFr(value, digits = 1) {
  const label = formatNumberFr(value, digits);
  return label ? `${label} %` : "";
}

export function formatVatRateFr(value) {
  const parsed = safeNumber(value);
  if (parsed === null) {
    return "";
  }
  const normalized = parsed > 1 ? parsed : parsed * 100;
  return `${formatNumberFr(normalized, 2)} %`;
}

export function formatPhoneFr(value) {
  return sanitizeNullableText(value, "");
}

export function formatNullable(value, fallback = "") {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }
  return sanitizeNullableText(value, fallback);
}