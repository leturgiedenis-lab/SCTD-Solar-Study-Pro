from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SECTIONS = ROOT / "frontend" / "js" / "pdf" / "PdfReportSectionsV1.js"
FOOTER = ROOT / "frontend" / "js" / "pdf" / "template" / "SCTDPdfFooter.js"
PREVIEW = ROOT / "frontend" / "pdf-preview" / "index.html"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_cover_layout_present():
    content = _read(SECTIONS)
    assert "ÉTUDE PHOTOVOLTAÏQUE PERSONNALISÉE" in content
    assert "Informations client et projet" in content


def test_synthesis_layout_present():
    content = _read(SECTIONS)
    assert "Synthese du projet" in content
    assert "Nombre de panneaux" in content
    assert "Retour simple" in content


def test_layout_page_contains_image_and_summary():
    content = _read(SECTIONS)
    assert "Synthèse calepinage" in content
    assert "Répartition par toiture" in content


def test_production_page_contains_multi_chart_blocks():
    content = _read(SECTIONS)
    assert "drawAnnualSummaryChartV1" in content
    assert "drawMonthlyBarsV1" in content
    assert "drawProductionCurveV1" in content
    assert "Tableau mensuel" in content


def test_finance_and_quote_pages_preserve_totals_and_lines():
    content = _read(SECTIONS)
    assert "Projection annuelle" in content
    assert "Prestations" in content
    assert "totalTtc" in content


def test_last_page_contains_recap_qr_signatures_and_cgv():
    content = _read(SECTIONS)
    assert "Récapitulatif final" in content
    assert "drawPseudoQrCodeV1" in content
    assert "Signature client" in content
    assert "Conditions générales de vente" in content


def test_footer_contains_template_version_and_coordinates():
    content = _read(FOOTER)
    assert "Template" in content
    assert "companyAddress" in content
    assert "companyPhone" in content


def test_pdf_preview_route_and_debug_available():
    content = _read(PREVIEW)
    assert "Route: /pdf-preview" in content
    assert "Mode debug" in content
    assert "pdf-frame" in content
    assert "Complet" in content
    assert "Partiel" in content
    assert "Données manquantes" in content
    assert "app-frame" not in content
