from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RENDERER = ROOT / "frontend" / "js" / "pdf" / "pages" / "quote" / "QuotePdfRenderer.js"
TABLE = ROOT / "frontend" / "js" / "pdf" / "pages" / "quote" / "QuotePdfTableRenderer.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_quote_renderer_has_business_blocks():
    assert TABLE.exists()
    content = _read(RENDERER)
    assert "quotation" in content
    assert "warranties" in content
    assert "terms" in content
    assert "getPageData(" in content
    assert "validatePageData(" in content
    assert "estimatePageCount(" in content
    assert "renderPages(" in content
