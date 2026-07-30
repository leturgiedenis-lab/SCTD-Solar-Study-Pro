from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "frontend" / "js" / "pdf" / "pages" / "company" / "CompanyPresentationPdfPage.js"
DATA = ROOT / "frontend" / "js" / "pdf" / "pages" / "company" / "CompanyPresentationPdfData.js"
RENDERER = ROOT / "frontend" / "js" / "pdf" / "pages" / "company" / "CompanyPresentationPdfRenderer.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_company_module_files_exist():
    assert PAGE.exists()
    assert DATA.exists()
    assert RENDERER.exists()


def test_company_renderer_contract():
    content = _read(RENDERER)
    page = _read(PAGE)
    assert "getPageData(" in content
    assert "validatePageData(" in content
    assert "estimatePageCount(" in content
    assert "renderPages(" in content
    assert "company-presentation" in page
