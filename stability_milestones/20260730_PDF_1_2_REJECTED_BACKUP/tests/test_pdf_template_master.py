from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
PDF_DIR = ROOT / "frontend" / "js" / "pdf"
TEMPLATE_DIR = PDF_DIR / "template"
SECTIONS_FILE = PDF_DIR / "PdfReportSectionsV1.js"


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
    assert "1.2.0 Professional" in content


def test_pdf_data_exposes_template_version():
    content = _read(PDF_DIR / "PdfReportDataV1.js")
    assert "template:" in content
    assert "SCTD_PDF_TEMPLATE_VERSION" in content


def test_sections_uses_shared_components_and_tokens():
    content = _read(SECTIONS_FILE)
    assert "drawSctdPdfHeaderV1" in content
    assert "drawSctdPdfFooterV1" in content
    assert "drawSctdPdfSectionTitleV1" in content
    assert "drawSctdPdfInfoCardV1" in content
    assert "drawSctdPdfMetricCardV1" in content
    assert "drawSctdPdfImageContainV1" in content
    assert "drawSctdPdfTableV1" in content
    assert "SCTD_PDF_TOKENS" in content


def test_sections_has_no_hardcoded_hex_colors():
    content = _read(SECTIONS_FILE)
    hex_matches = re.findall(r"#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})", content)
    assert not hex_matches, f"Hardcoded hex colors found: {sorted(set(hex_matches))}"


def test_sections_has_no_raw_setcolor_with_hex_literals():
    content = _read(SECTIONS_FILE)
    forbidden = [
        r"setTextColor\(\s*\"#",
        r"setFillColor\(\s*\"#",
        r"setDrawColor\(\s*\"#",
    ]
    for pattern in forbidden:
        assert not re.search(pattern, content), f"Forbidden raw style pattern found: {pattern}"


def test_sections_do_not_use_local_currency_or_date_formatting():
    content = _read(SECTIONS_FILE)
    assert "Intl.NumberFormat" not in content
    assert ".toLocaleDateString(" not in content


def test_sections_direct_add_page_is_centralized():
    content = _read(SECTIONS_FILE)
    add_page_calls = re.findall(r"doc\.addPage\(", content)
    assert len(add_page_calls) == 1, "doc.addPage should remain centralized in addPdfPageV1"


def test_pdf_preview_route_exists():
    preview_page = ROOT / "frontend" / "pdf-preview" / "index.html"
    assert preview_page.exists(), "Missing /pdf-preview view"
    content = _read(preview_page)
    assert "Template:" in content
    assert "Mode debug" in content
    assert "btn-preview" in content
