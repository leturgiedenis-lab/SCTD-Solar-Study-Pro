import { SCTD_PDF_TOKENS } from "./SCTDPdfTokens.js";

export function createSctdPdfTheme() {
  const tokens = SCTD_PDF_TOKENS;
  return {
    page: {
      format: tokens.page.format,
      orientation: "portrait",
      marginTop: tokens.page.marginTopMm,
      marginRight: tokens.page.marginRightMm,
      marginBottom: tokens.page.marginBottomMm,
      marginLeft: tokens.page.marginLeftMm,
      footerHeight: tokens.page.footerHeightMm,
      headerHeight: tokens.page.headerHeightMm
    },
    colors: {
      primary: tokens.colors.accent,
      secondary: tokens.colors.accentDark,
      dark: tokens.colors.primary,
      text: tokens.colors.text,
      muted: tokens.colors.muted,
      border: tokens.colors.border,
      background: tokens.colors.surface,
      white: tokens.colors.background,
      danger: tokens.colors.error
    },
    typography: {
      fontFamily: tokens.typography.fontFamily,
      tableFontFamily: tokens.typography.tableFontFamily,
      title: tokens.typography.coverTitlePt,
      sectionTitle: tokens.typography.pageTitlePt,
      subsectionTitle: tokens.typography.sectionTitlePt,
      body: tokens.typography.bodyPt,
      small: tokens.typography.tablePt,
      caption: tokens.typography.captionPt
    },
    spacing: {
      xs: tokens.spacing.xsMm,
      sm: tokens.spacing.smMm,
      md: tokens.spacing.mdMm,
      lg: tokens.spacing.lgMm,
      xl: tokens.spacing.xlMm
    }
  };
}

export const SCTD_PDF_THEME = Object.freeze(createSctdPdfTheme());
