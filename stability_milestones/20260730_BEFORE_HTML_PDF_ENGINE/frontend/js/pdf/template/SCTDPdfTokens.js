function deepFreeze(value) {
  if (!value || typeof value !== "object") {
    return value;
  }
  Object.getOwnPropertyNames(value).forEach((key) => {
    deepFreeze(value[key]);
  });
  return Object.freeze(value);
}

export const SCTD_PDF_TEMPLATE_VERSION = "1.2.0 Professional";

export const SCTD_PDF_TOKENS = deepFreeze({
  template: {
    version: SCTD_PDF_TEMPLATE_VERSION,
    documentType: "SCTD Master PDF Template"
  },
  page: {
    format: "a4",
    widthMm: 210,
    heightMm: 297,
    marginTopMm: 14,
    marginRightMm: 16,
    marginBottomMm: 16,
    marginLeftMm: 16,
    headerHeightMm: 16,
    footerHeightMm: 9
  },
  colors: {
    primary: "#123D32",
    accent: "#24A57A",
    accentDark: "#147A5A",
    text: "#17251F",
    muted: "#61716C",
    border: "#D7E0DC",
    background: "#FFFFFF",
    surface: "#F7FAF8",
    surfaceAlt: "#FAFCFB",
    warning: "#A56800",
    warningSurface: "#FFF4ED",
    warningBorder: "#F79009",
    error: "#A52828"
  },
  typography: {
    fontFamily: "helvetica",
    tableFontFamily: "helvetica",
    coverTitlePt: 26,
    pageTitlePt: 15,
    sectionTitlePt: 13,
    subsectionTitlePt: 11,
    cardValuePt: 12.5,
    bodyPt: 9,
    tablePt: 8.4,
    captionPt: 7,
    footerPt: 7,
    microPt: 6
  },
  spacing: {
    xsMm: 2,
    smMm: 4,
    mdMm: 6,
    lgMm: 10,
    xlMm: 14
  },
  radius: {
    cardMm: 3,
    smallMm: 1.5
  },
  border: {
    thinMm: 0.2,
    normalMm: 0.35,
    accentMm: 0.8
  },
  fallback: {
    notProvided: "Non renseigne",
    toCompute: "A calculer",
    withoutBattery: "Sans batterie",
    noPanel: "Aucun panneau",
    notApplicable: "Non applicable"
  }
});
