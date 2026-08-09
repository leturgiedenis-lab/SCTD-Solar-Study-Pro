export function sanitizePdfText(value) {
  return String(value ?? "")
    .replace(/Ã©/g, "é")
    .replace(/Ã¨/g, "è")
    .replace(/Ãª/g, "ê")
    .replace(/Ã /g, "à")
    .replace(/Ã¢/g, "â")
    .replace(/Ã®/g, "î")
    .replace(/Ã´/g, "ô")
    .replace(/Ã»/g, "û")
    .replace(/â€™/g, "'")
    .replace(/â€“/g, "-")
    .replace(/\s+,/g, ",")
    .replace(/,+\s*,+/g, ", ")
    .replace(/,\s*(Information\s+a\s+completer|Information\s+a\s+compl[ée]ter)/gi, " Information a completer")
    .replace(/,\s*completer/gi, " completer")
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s([;:.!?])/g, "$1")
    .trim();
}

export function sanitizeNullableText(value, fallback = "") {
  const sanitized = sanitizePdfText(value);
  if (!sanitized || sanitized === "undefined" || sanitized === "null" || sanitized === "NaN" || sanitized === "[object Object]") {
    return fallback;
  }
  return sanitized;
}

export function sanitizeHtmlText(value) {
  return sanitizePdfText(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizeFrenchAddress(input = "") {
  const raw = sanitizePdfText(input);
  if (!raw) {
    return "";
  }

  const compact = raw.replace(/\s+/g, " ").trim();
  const match = compact.match(/^(.*?)(\d{5})\s+([A-Za-zÀ-ÖØ-öø-ÿ' -]+)$/);
  if (!match) {
    return compact;
  }

  const street = sanitizePdfText(match[1]).replace(/[;,]+$/g, "").trim();
  const postalCode = sanitizePdfText(match[2]).trim();
  let city = sanitizePdfText(match[3]).trim();

  const duplicateTail = new RegExp(`(?:^|\\s)${postalCode}\\s+${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  const streetWithoutDup = street.replace(duplicateTail, "").trim();

  city = city
    .replace(/\s+/g, " ")
    .replace(/\b([A-Za-zÀ-ÖØ-öø-ÿ])/g, (token) => token.toUpperCase());

  return sanitizePdfText([streetWithoutDup || street, `${postalCode} ${city}`].filter(Boolean).join(", "));
}