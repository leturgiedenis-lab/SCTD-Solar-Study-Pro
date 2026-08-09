from __future__ import annotations

import json
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
VIEW_MODEL = ROOT / "frontend" / "js" / "pdf-html" / "SctdPdfViewModel.js"


def _resolve_quote_panel_metrics(quote_payload: dict) -> dict:
    script = """
import { pathToFileURL } from 'node:url';

const payload = JSON.parse(process.argv[1] || '{}');
const modulePath = process.argv[2];
const mod = await import(pathToFileURL(modulePath).href);
const result = mod.resolveQuotePanelMetricsV1(payload);
console.log(JSON.stringify(result));
""".strip()

    completed = subprocess.run(
        [
            "node",
            "--input-type=module",
            "-e",
            script,
            json.dumps(quote_payload),
            str(VIEW_MODEL),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(completed.stdout.strip() or "{}")


def test_panel_count_sums_active_panel_line_quantities() -> None:
    quote = {
        "items": [
            {"designation": "Panneau 500 Wc", "productFamily": "panel", "quantity": 10},
            {"designation": "Module PV 500 Wc", "productFamily": "panel", "quantity": 7},
            {"designation": "Structure de pose", "productFamily": "structure", "quantity": 17},
        ]
    }

    metrics = _resolve_quote_panel_metrics(quote)

    assert metrics["panelCount"] == 17
    assert metrics["panelCountSource"] == "quote.panel_lines.quantity_sum"


def test_snapshot_quantity_has_priority_over_line_quantity() -> None:
    quote = {
        "items": [
            {
                "designation": "Panneau 500 Wc",
                "productFamily": "panel",
                "quantity": 1,
                "snapshot": {"quantity": 17},
            }
        ]
    }

    metrics = _resolve_quote_panel_metrics(quote)

    assert metrics["panelCount"] == 17
    assert metrics["quantityResolution"][0]["quantitySource"] == "snapshot.quantity"


def test_quantity_resolver_supports_qty_field() -> None:
    quote = {
        "items": [
            {"designation": "Panneau 500 Wc", "productFamily": "panel", "qty": 17}
        ]
    }

    metrics = _resolve_quote_panel_metrics(quote)

    assert metrics["panelCount"] == 17
    assert metrics["quantityResolution"][0]["quantitySource"] == "qty"


def test_quantity_resolver_supports_line_quantity_field() -> None:
    quote = {
        "items": [
            {"designation": "Panneau 500 Wc", "productFamily": "panel", "lineQuantity": 17}
        ]
    }

    metrics = _resolve_quote_panel_metrics(quote)

    assert metrics["panelCount"] == 17
    assert metrics["quantityResolution"][0]["quantitySource"] == "lineQuantity"


def test_panel_classifier_excludes_non_panel_lines() -> None:
    quote = {
        "items": [
            {"designation": "Coffret AC triphase", "productFamily": "coffret", "quantity": 1},
            {"designation": "Forfait livraison", "productFamily": "other", "quantity": 1},
            {"designation": "Structure rails aluminium", "productFamily": "structure", "quantity": 17},
        ]
    }

    metrics = _resolve_quote_panel_metrics(quote)

    assert metrics["panelCount"] is None
    assert metrics["hasPanelLines"] is False


def test_module_id_count_is_used_as_fallback() -> None:
    quote = {
        "items": [
            {
                "designation": "Panneau 500 Wc",
                "productFamily": "panel",
                "quantity": 0,
                "modules": [{"moduleId": "M1"}, {"moduleId": "M2"}, {"moduleId": "M3"}],
            }
        ]
    }

    metrics = _resolve_quote_panel_metrics(quote)

    assert metrics["panelCount"] == 3
    assert metrics["panelCountSource"] == "quote.modules.count"


def test_resolver_never_falls_back_to_panel_line_count() -> None:
    quote = {
        "items": [
            {"designation": "Panneau 500 Wc", "productFamily": "panel"},
            {"designation": "Panneau 500 Wc", "productFamily": "panel"},
        ]
    }

    metrics = _resolve_quote_panel_metrics(quote)

    assert metrics["panelCount"] is None
    assert len(metrics["panelLines"]) == 2


def test_installed_power_watts_is_quantity_times_unit_power() -> None:
    quote = {
        "items": [
            {
                "designation": "Panneau 500 Wc",
                "productFamily": "panel",
                "quantity": 17,
                "snapshot": {"panelPowerW": 500},
            }
        ]
    }

    metrics = _resolve_quote_panel_metrics(quote)

    assert metrics["panelCount"] == 17
    assert metrics["panelPowerW"] == 500
    assert metrics["installedPowerW"] == 8500
    assert metrics["powerKwc"] == 8.5


def test_missing_panel_quantity_is_reported_when_panel_lines_detected() -> None:
    quote = {
        "items": [
            {
                "designation": "Generateur photovoltaique - panneaux",
                "description": "Ligne panneau sans quantite exploitable",
                "productFamily": "panel",
            }
        ]
    }

    metrics = _resolve_quote_panel_metrics(quote)

    assert metrics["hasPanelLines"] is True
    assert metrics["missingPanelQuantity"] is True
    assert metrics["panelCount"] is None
