from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RENDERER = ROOT / "frontend" / "js" / "pdf" / "pages" / "layout" / "LayoutPresentationPdfRenderer.js"
PAGE = ROOT / "frontend" / "js" / "pdf" / "pages" / "layout" / "LayoutPresentationPdfPage.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_layout_renderer_contract_and_scope():
    content = _read(RENDERER)
    page = _read(PAGE)
    assert "layout-presentation" in page
    assert "projectSummary" in content
    assert "layout: true" in content
    assert "getPageData(" in content
    assert "validatePageData(" in content
    assert "estimatePageCount(" in content
    assert "renderPages(" in content
