from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RENDERER = ROOT / "frontend" / "js" / "pdf" / "pages" / "annexes" / "AnnexesPdfRenderer.js"
REGISTRY = ROOT / "frontend" / "js" / "pdf" / "pages" / "annexes" / "AnnexDocumentRegistry.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_annexes_registry_structure_and_renderer_contract():
    registry = _read(REGISTRY)
    renderer = _read(RENDERER)
    assert 'type: "pdf"' in registry or 'type: "generated"' in registry
    assert "clientSpecific" in registry
    assert "projectSpecific" in registry
    assert "annexes" in renderer
    assert "renderPages(" in renderer
