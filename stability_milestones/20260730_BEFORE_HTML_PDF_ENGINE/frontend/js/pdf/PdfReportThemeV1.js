export const PdfReportThemeV1 = {
  page: {
    format: "a4",
    orientation: "portrait",
    marginTop: 14,
    marginRight: 16,
    marginBottom: 16,
    marginLeft: 16,
    footerHeight: 9,
    headerHeight: 16
  },
  colors: {
    primary: "#0C8F79",
    secondary: "#66D900",
    dark: "#183C34",
    text: "#1F2933",
    muted: "#667085",
    border: "#D8E0DC",
    background: "#F5F8F6",
    white: "#FFFFFF",
    danger: "#B42318"
  },
  typography: {
    fontFamily: "helvetica",
    tableFontFamily: "helvetica",
    title: 22,
    sectionTitle: 15,
    subsectionTitle: 11,
    body: 9,
    small: 8,
    caption: 7
  },
  spacing: {
    xs: 2,
    sm: 4,
    md: 6,
    lg: 10,
    xl: 14
  }
};

function normalizePdfTextGlyphsV1(value) {
  return String(value ?? "")
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatCurrencyFrV1(value) {
  const formatted = new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR"
  }).format(Number(value || 0));
  return normalizePdfTextGlyphsV1(formatted);
}

export function formatNumberFrV1(value, digits = 0) {
  const formatted = new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(Number(value || 0));
  return normalizePdfTextGlyphsV1(formatted);
}

export function formatPercentFrV1(value, digits = 1) {
  return normalizePdfTextGlyphsV1(`${formatNumberFrV1(value, digits)} %`);
}

export function formatDateFrV1(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleDateString("fr-FR");
}
