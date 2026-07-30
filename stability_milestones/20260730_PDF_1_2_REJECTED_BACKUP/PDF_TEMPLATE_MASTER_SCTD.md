# SCTD PDF Master Template

Template version: 1.2.0 Professional

## Changelog

- 1.0.0: creation du gabarit maitre et branchement sur le moteur jsPDF actif.
- 1.1.0: migration stricte des sections, suppression des styles hardcodes dans les sections, pagination centralisee, vue /pdf-preview, et tests anti-hardcoding renforces.
- 1.2.0 Professional: refonte de presentation, regles de donnees absentes (complet/partiel/absent), pagination renforcée, separation devis/recap/CGV, et studio modulaire professionnalise.

This project uses one mandatory PDF template architecture for all current and future PDF exports.

## Mandatory architecture

- frontend/js/pdf/template/SCTDPdfTokens.js
- frontend/js/pdf/template/SCTDPdfTheme.js
- frontend/js/pdf/template/SCTDPdfFormatters.js
- frontend/js/pdf/template/SCTDPdfAssets.js
- frontend/js/pdf/template/SCTDPdfDocument.js
- frontend/js/pdf/template/SCTDPdfLayoutEngine.js
- frontend/js/pdf/template/SCTDPdfPage.js
- frontend/js/pdf/template/SCTDPdfHeader.js
- frontend/js/pdf/template/SCTDPdfFooter.js
- frontend/js/pdf/template/SCTDPdfSection.js
- frontend/js/pdf/template/SCTDPdfCard.js
- frontend/js/pdf/template/SCTDPdfMetricCard.js
- frontend/js/pdf/template/SCTDPdfInfoCard.js
- frontend/js/pdf/template/SCTDPdfTable.js
- frontend/js/pdf/template/SCTDPdfImage.js
- frontend/js/pdf/template/SCTDPdfChart.js
- frontend/js/pdf/template/SCTDPdfPageBreak.js

## Rules

1. New PDF pages must be registered through SCTDPdfDocument.
2. Shared page dimensions, margins, and typography must come from SCTDPdfTokens only.
3. Header and footer must use shared components.
4. Formatting must use SCTDPdfFormatters.
5. No direct undefined/null/NaN in rendered output.
6. No alternate PDF generator path for study and quote export.

## Scope

This template currently powers the professional PDF report generated from:

- frontend/js/pdf/PdfReportEngineV1.js
- frontend/js/pdf/PdfReportSectionsV1.js
- frontend/js/pdf/PdfReportDataV1.js

Future CRM exports and installer packs must also consume this template.
