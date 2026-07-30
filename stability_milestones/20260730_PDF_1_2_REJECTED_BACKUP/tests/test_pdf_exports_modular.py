from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXPORT = ROOT / "frontend" / "js" / "pdf" / "PdfReportExportV1.js"
APP = ROOT / "frontend" / "js" / "app.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_export_api_exposes_module_and_manifest_generation():
    content = _read(EXPORT)
    assert "generatePdfPreviewFromManifestV1" in content
    assert "generatePdfPreviewForModuleV1" in content
    assert "downloadPdfReportFromManifestV1" in content
    assert "downloadPdfModuleReportV1" in content
    assert "listPdfPageModulesV1" in content


def test_app_bridge_actions_exist():
    content = _read(APP)
    assert "SCTD_PDF_BRIDGE_REQUEST" in content
    assert "GET_MODULE_REGISTRY" in content
    assert "GENERATE_MANIFEST_PREVIEW" in content
    assert "DOWNLOAD_MANIFEST" in content
    assert "DOWNLOAD_MODULE" in content
