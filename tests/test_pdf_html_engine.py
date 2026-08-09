from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PDF_SERVER = ROOT / "pdf-server"
FRONTEND_HTML = ROOT / "frontend" / "js" / "pdf-html"
PREVIEW = ROOT / "frontend" / "pdf-preview" / "index.html"
APP = ROOT / "frontend" / "js" / "app.js"
DOCKER_COMPOSE = ROOT / "docker-compose.pdf.yml"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_html_pdf_server_files_exist():
    required = [
        PDF_SERVER / "server.js",
        PDF_SERVER / "package.json",
        PDF_SERVER / "server" / "pdf" / "chromium-v2" / "ChromiumEngineV2.js",
        PDF_SERVER / "server" / "pdf" / "chromium-v2" / "HtmlRendererV2.js",
        PDF_SERVER / "server" / "pdf" / "chromium-v2" / "BrowserPool.js",
        PDF_SERVER / "server" / "pdf" / "chromium-v2" / "PdfPipeline.js",
        PDF_SERVER / "server" / "pdf" / "chromium-v2" / "PdfDiagnostics.js",
        PDF_SERVER / "server" / "pdf" / "chromium-v2" / "AssetResolver.js",
        PDF_SERVER / "server" / "pdf" / "chromium" / "PuppeteerPdfOptions.js",
        PDF_SERVER / "server" / "pdf" / "chromium" / "PdfTemporaryFileService.js",
        PDF_SERVER / "server" / "pdf" / "chromium" / "PdfMergeService.js",
        PDF_SERVER / "server" / "pdf" / "chromium" / "GotenbergPdfService.js",
        PDF_SERVER / "server" / "pdf" / "routes" / "pdfRoutes.js",
        PDF_SERVER / "server" / "pdf" / "templates" / "core" / "document.html",
        PDF_SERVER / "server" / "pdf" / "templates" / "partials" / "quote.html",
        PDF_SERVER / "tests" / "pdf" / "runPdfTests.js",
        PDF_SERVER / "tests" / "pdf" / "pdfSmokeTest.js",
        FRONTEND_HTML / "SctdPdfViewModel.js",
        FRONTEND_HTML / "SctdPdfModuleRegistry.js",
        FRONTEND_HTML / "SctdPdfManifest.js",
        FRONTEND_HTML / "SctdPdfPreviewController.js",
        FRONTEND_HTML / "SctdPdfApiClient.js",
        FRONTEND_HTML / "SctdPdfFormatters.js",
        FRONTEND_HTML / "SctdPdfSanitizer.js",
        ROOT / "frontend" / "js" / "pdf-v2" / "PdfEngine.js",
        ROOT / "frontend" / "js" / "pdf-v2" / "PdfContext.js",
        ROOT / "frontend" / "js" / "pdf-v2" / "PdfRenderer.js",
        ROOT / "frontend" / "js" / "pdf-v2" / "PdfPreview.js",
        ROOT / "frontend" / "js" / "pdf-v2" / "PdfDownload.js",
        ROOT / "frontend" / "js" / "pdf-v2" / "PdfDiagnostics.js",
        ROOT / "frontend" / "js" / "pdf-v2" / "PdfAssets.js",
        DOCKER_COMPOSE,
    ]

    missing = [str(path.relative_to(ROOT)) for path in required if not path.exists()]
    assert not missing, f"Missing HTML/Chromium PDF files: {missing}"


def test_document_template_uses_single_continuous_quote_flow():
    content = _read(PDF_SERVER / "server" / "pdf" / "templates" / "core" / "document.html")
    assert 'partials/quote.html' in content
    assert 'partials/quote-summary.html' in content
    assert 'partials/signatures.html' in content
    assert 'partials/cgv.html' in content
    assert 'partials/withdrawal-form.html' in content
    assert 'partials/company.html' in content
    assert 'partials/project-summary.html' in content
    assert 'partials/layout.html' in content
    assert 'partials/production.html' in content
    assert 'partials/equipment.html' in content
    assert 'partials/finance.html' in content


def test_preview_and_app_reference_chromium_pipeline():
    preview = _read(PREVIEW)
    app = _read(APP)
    assert "Générer PDF Chromium V2" in preview
    assert "Moteur: Chromium V2" in preview
    assert "createSctdPdfPreviewController" in preview
    assert "createPdfEngineV2" in app
    assert "PDF_RENDERER = \"chromium-v2\"" in app
    assert "report-download-pdf-v1" in app


def test_api_routes_cover_html_and_pdf_generation():
    content = _read(PDF_SERVER / "server" / "pdf" / "routes" / "pdfRoutes.js")
    for route in [
        "/health",
        "/render-html",
        "/generate",
        "/generate-module",
        "/generate-quote",
        "/merge-annexes",
    ]:
        assert route in content


def test_view_model_contract_contains_modules_and_quote_terms():
    content = _read(FRONTEND_HTML / "SctdPdfViewModel.js")
    assert "buildSctdPdfViewModel" in content
    assert "termsHtml" in content
    assert "withdrawalFormHtml" in content
    assert "modules:" in content
    assert "quote:" in content
    assert "sourceContext?.annexes" in content
    assert "sourceContext?.schema?.imageUrl" in content