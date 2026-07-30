export function sanitizePdfText(value) {
  return String(value ?? "")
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