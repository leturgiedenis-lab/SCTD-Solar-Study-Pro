from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PDF_DIR = ROOT / "frontend" / "js" / "pdf"
TEMPLATE_DIR = PDF_DIR / "template"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_template_core_files_exist():
    required = [
        "SCTDPdfTokens.js",
        "SCTDPdfTheme.js",
        "SCTDPdfFormatters.js",
        "SCTDPdfAssets.js",
        "SCTDPdfDocument.js",
        "SCTDPdfLayoutEngine.js",
        "SCTDPdfPage.js",
        "SCTDPdfHeader.js",
        "SCTDPdfFooter.js",
        "SCTDPdfSection.js",
        "SCTDPdfCard.js",
        "SCTDPdfMetricCard.js",
        "SCTDPdfInfoCard.js",
        "SCTDPdfTable.js",
        "SCTDPdfImage.js",
        "SCTDPdfChart.js",
        "SCTDPdfPageBreak.js",
    ]
    missing = [name for name in required if not (TEMPLATE_DIR / name).exists()]
    assert not missing, f"Missing template files: {missing}"


def test_engine_uses_master_template_components():
    content = _read(PDF_DIR / "PdfReportEngineV1.js")
    assert "SCTDPdfDocument" in content
    assert "SCTDPdfLayoutEngine" in content
    assert "SCTD_PDF_TEMPLATE_VERSION" in content


def test_theme_is_centralized_on_template_tokens():
    content = _read(PDF_DIR / "PdfReportThemeV1.js")
    assert "SCTD_PDF_THEME" in content
    assert "SCTDPdfFormatters" in content


def test_no_legacy_html_print_pipeline_in_pdf_engine():
    content = _read(PDF_DIR / "PdfReportEngineV1.js")
    assert "window.print" not in content
    assert "html2canvas" not in content


def test_master_tokens_are_immutable_and_versioned():
    content = _read(TEMPLATE_DIR / "SCTDPdfTokens.js")
    assert "Object.freeze" in content
    assert "SCTD_PDF_TEMPLATE_VERSION" in content


def test_pdf_data_exposes_template_version():
    content = _read(PDF_DIR / "PdfReportDataV1.js")
    assert "template:" in content
    assert "SCTD_PDF_TEMPLATE_VERSION" in content
