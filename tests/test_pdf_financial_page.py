from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RENDERER = ROOT / "frontend" / "js" / "pdf" / "pages" / "finance" / "FinancialPdfRenderer.js"
DATA = ROOT / "frontend" / "js" / "pdf" / "pages" / "finance" / "FinancialPdfData.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_financial_renderer_contract_and_warning_text():
    renderer = _read(RENDERER)
    data = _read(DATA)
    assert "finance" in renderer
    assert "estimations" in data
    assert "getPageData(" in renderer
    assert "validatePageData(" in renderer
    assert "estimatePageCount(" in renderer
    assert "renderPages(" in renderer
