from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RENDERER = ROOT / "frontend" / "js" / "pdf" / "pages" / "options" / "QuoteOptionsPdfRenderer.js"
DATA = ROOT / "frontend" / "js" / "pdf" / "pages" / "options" / "QuoteOptionsPdfData.js"
PAGE = ROOT / "frontend" / "js" / "pdf" / "pages" / "options" / "QuoteOptionsPdfPage.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_options_renderer_contract_and_disclaimer():
    renderer = _read(RENDERER)
    data = _read(DATA)
    page = _read(PAGE)
    assert "quote-options" in page
    assert "equipment: true" in renderer
    assert "non incluses" in data or "ne sont pas incluses" in data
    assert "renderPages(" in renderer
