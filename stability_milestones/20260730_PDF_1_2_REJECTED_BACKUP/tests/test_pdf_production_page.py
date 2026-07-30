from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RENDERER = ROOT / "frontend" / "js" / "pdf" / "pages" / "production" / "ProductionPdfRenderer.js"
CHART = ROOT / "frontend" / "js" / "pdf" / "pages" / "production" / "ProductionChartRenderer.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_production_renderer_and_chart_component_exist():
    assert CHART.exists()
    content = _read(RENDERER)
    assert "production" in content
    assert "electricalDiagram" in content
    assert "getPageData(" in content
    assert "validatePageData(" in content
    assert "estimatePageCount(" in content
    assert "renderPages(" in content
