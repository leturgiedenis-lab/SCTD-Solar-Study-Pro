from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REGISTRY = ROOT / "frontend" / "js" / "pdf" / "document" / "SCTDPdfPageRegistry.js"
MANIFEST = ROOT / "frontend" / "js" / "pdf" / "document" / "SCTDPdfManifest.js"
FULL = ROOT / "frontend" / "js" / "pdf" / "document" / "SCTDFullReportPdf.js"
PREVIEW = ROOT / "frontend" / "pdf-preview" / "index.html"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_registry_contains_all_modules():
    content = _read(REGISTRY)
    manifest = _read(MANIFEST)
    for token in [
        "CompanyPresentationPdfRenderer",
        "LayoutPresentationPdfRenderer",
        "ProductionPdfRenderer",
        "QuotePdfRenderer",
        "QuoteOptionsPdfRenderer",
        "FinancialPdfRenderer",
        "AnnexesPdfRenderer",
    ]:
        assert token in content
    for page_id in [
        "cover",
        "company-presentation",
        "project-summary",
        "layout-presentation",
        "production",
        "single-line-diagram",
        "equipment",
        "finance",
        "quote",
        "quote-options",
        "recap-signatures",
        "cgv",
        "annexes",
    ]:
        assert page_id in content

    for token in ["quoteOnly", "studyOnly", "buildManifestFromRegistryV1"]:
        assert token in manifest


def test_registry_keeps_professional_document_order():
    content = _read(REGISTRY)
    expected_sequence = [
        'id: "cover"',
        'id: "company-presentation"',
        'id: "project-summary"',
        'id: "layout-presentation"',
        'id: "production"',
        'id: "single-line-diagram"',
        'id: "equipment"',
        'id: "finance"',
        'id: "quote"',
        'id: "quote-options"',
        'id: "recap-signatures"',
        'id: "cgv"',
        'id: "annexes"',
    ]

    cursor = 0
    for token in expected_sequence:
        found_at = content.find(token, cursor)
        assert found_at >= 0, f"Missing token in registry order: {token}"
        cursor = found_at + len(token)


def test_manifest_and_full_report_support_modularity():
    manifest = _read(MANIFEST)
    full = _read(FULL)
    assert "getDefaultPdfManifestV1" in manifest
    assert "quoteOnly" in manifest
    assert "studyOnly" in manifest
    assert "generatePdfFromManifestV1" in full
    assert "generatePdfForModuleV1" in full


def test_preview_is_document_studio_not_client_form_embed():
    content = _read(PREVIEW)
    assert "Selection des pages" in content
    assert "Telecharger module" in content
    assert "SCTD_PDF_BRIDGE_REQUEST" in content
    assert "pages PDF reelles" in content
