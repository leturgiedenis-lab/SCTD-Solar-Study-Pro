from __future__ import annotations

import json
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PDF_RENDERER = ROOT / "frontend" / "js" / "pdf-v2" / "PdfRenderer.js"
PDF_CONTEXT = ROOT / "frontend" / "js" / "pdf-v2" / "PdfContext.js"
MODULE_REGISTRY = ROOT / "frontend" / "js" / "pdf-html" / "SctdPdfModuleRegistry.js"
MANIFEST = ROOT / "frontend" / "js" / "pdf-html" / "SctdPdfManifest.js"
VIEW_MODEL = ROOT / "frontend" / "js" / "pdf-html" / "SctdPdfViewModel.js"
EXPORT_SELECTION = ROOT / "frontend" / "js" / "pdf" / "ExportSelectionV1.js"
DIAGNOSTICS = ROOT / "frontend" / "js" / "pdf-v2" / "PdfDiagnostics.js"


def _run_node(payload: dict) -> dict:
    script = """
import { pathToFileURL } from 'node:url';

const payload = JSON.parse(process.argv[2] || '{}');
const paths = JSON.parse(process.argv[3] || '{}');

globalThis.window = globalThis.window || {
    location: { origin: 'http://127.0.0.1:8000' },
    SCTD_PDF_SERVER_URL: 'http://127.0.0.1:4174',
};

const { createPdfRenderer } = await import(pathToFileURL(paths.renderer).href);
const apiClient = { async getHealth() { return { ok: true }; }, async generate() { return { html: '', blob: null, filename: 'noop.pdf', diagnostics: null }; } };
const renderer = createPdfRenderer({ apiClient });

try {
  const prepared = renderer.prepare({
    projectContext: payload,
    documentType: 'full-report',
    documentTitle: 'Test Panel Layout'
  });
  console.log(JSON.stringify({ ok: true, payload: prepared.payload, viewModel: prepared.viewModel }));
} catch (error) {
  console.log(JSON.stringify({
    ok: false,
    message: error?.message || String(error),
    code: error?.details?.code || '',
    userMessage: error?.details?.userMessage || '',
    droppedSelectedPages: error?.details?.droppedSelectedPages || []
  }));
}
""".strip()

    completed = subprocess.run(
        [
            "node",
            "--input-type=module",
            "-",
            json.dumps(payload),
            json.dumps(
                {
                    "renderer": str(PDF_RENDERER),
                    "context": str(PDF_CONTEXT),
                    "registry": str(MODULE_REGISTRY),
                    "manifest": str(MANIFEST),
                    "viewModel": str(VIEW_MODEL),
                    "selection": str(EXPORT_SELECTION),
                    "diagnostics": str(DIAGNOSTICS),
                }
            ),
        ],
        check=True,
        capture_output=True,
        input=script,
        text=True,
    )
    return json.loads(completed.stdout.strip() or "{}")


def _project_context(layout_data_url: str, *, panel_count: int = 10, roof_count: int = 1) -> dict:
    return {
        "allowIncoherentPdf": True,
        "requestedModules": {
            "cover": True,
            "projectSummary": True,
            "layout": True,
            "panel_layout": True,
            "production": True,
            "finance": False,
            "quotation": False,
            "terms": False,
            "withdrawal": False,
            "cgv": False,
            "annexes": False,
        },
        "pdfTrace": {"traceId": "TEST-PANEL-LAYOUT"},
        "projectContext": {"projectId": "PROJECT-1"},
        "applicationState": {"project": {"id": "PROJECT-1"}},
        "client": {"firstName": "Jean", "lastName": "Dupont"},
        "quote": {"reference": "DEV-1", "items": []},
        "production": {
            "annualProductionKwh": 4200,
            "panelCount": panel_count,
            "roofCount": roof_count,
            "installedPowerKwp": 5,
            "monthlyProductionKwh": [100] * 12,
        },
        "profitability": {},
        "profitabilityYearly": [],
        "layoutState": {
            "studyImage": layout_data_url,
            "studyImageMeta": {
                "panelCount": panel_count,
                "roofCount": roof_count,
                "projectId": "PROJECT-1",
                "captureVersion": "study-renderer-v1",
            },
            "reportOptions": {"layout": True},
        },
        "capture": {
            "dataUrl": layout_data_url,
            "mimeType": "image/png",
            "width": 1600,
            "height": 900,
            "panelCount": panel_count,
            "roofCount": roof_count,
            "projectId": "PROJECT-1",
            "captureVersion": "study-renderer-v1",
            "sizeBytes": len(layout_data_url),
            "source": "study-renderer-v1",
        },
        "productionRoofs": [{"name": "Toiture 1", "panelCount": panel_count, "installedPowerKwp": 5}],
        "branding": {},
        "roofMeta": {},
        "cgvText": "",
    }


def test_panel_layout_requires_real_image_when_selected() -> None:
    result = _run_node(_project_context(""))

    assert result["ok"] is False
    assert result["code"] == "PANEL_LAYOUT_IMAGE_REQUIRED"
    assert "calepinage" in result["userMessage"].lower()


def test_panel_layout_uses_image_when_present() -> None:
    png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wf2m2QAAAAASUVORK5CYII="
    result = _run_node(_project_context(png))

    assert result["ok"] is True
    assert result["viewModel"]["panelLayout"]["enabled"] is True
    assert result["viewModel"]["panelLayout"]["image"] == png
    assert "panel_layout" in result["payload"]["finalExportPages"]
