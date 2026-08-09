from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "pytest-dp-autonomous",
}

ALLOWED_PIPELINE = {"PENDING", "RUNNING", "PASSED", "FAILED", "BLOCKED", "RETRYING"}


def _create_project(client: TestClient, label: str) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": f"AUTO-{label}",
            "prenom": "DP",
            "email_principal": f"auto-dp-{label}@test.local",
            "telephone_principal": "0102030405",
        },
    )
    assert response.status_code == 201
    return response.json()["etudes"][0]["projet"]["id"]


def _patch_state(client: TestClient, project_id: str, changes: dict) -> None:
    response = client.patch(
        f"/api/internal/projects/{project_id}/state",
        headers=HEADERS,
        json={
            "sourceModule": "dpMairieV1",
            "eventType": "dp.mairie.inputs.updated",
            "actor": "pytest-dp-autonomous",
            "changes": changes,
            "payload": {"scenario": "autonomous-e2e"},
        },
    )
    assert response.status_code == 200


def _seed_complete_state(client: TestClient, project_id: str, *, power_kwc: float = 6.0, with_battery: bool = False, phase: str = "monophase") -> None:
    panel_count = 12 if power_kwc <= 6.0 else 18
    _patch_state(
        client,
        project_id,
        {
            "crm": {
                "client": {
                    "name": "Dossier de test - NE PAS DEPOSER",
                    "address": "1 Rue Exemple 75001 Paris",
                    "phone": "0102030405",
                    "email": "dp-auto@test.local",
                }
            },
            "gps": {"latitude": 48.8566, "longitude": 2.3522, "status": "VALIDE"},
            "site": {
                "address": {"line1": "1 Rue Exemple", "postalCode": "75001", "city": "Paris"},
                "cadastreRef": "AB-123",
                "surfaceM2": 120.0,
                "northDeg": 180,
            },
            "cadastre": {
                "validated": True,
                "selectedParcel": {
                    "section": "AB",
                    "number": "123",
                    "surface": 120.0,
                    "geometry": {
                        "polygon": [
                            {"x": 2.3515, "y": 48.8562},
                            {"x": 2.3527, "y": 48.8562},
                            {"x": 2.3527, "y": 48.8570},
                            {"x": 2.3515, "y": 48.8570},
                        ]
                    },
                },
            },
            "dpMairieV1": {
                "geoValidation": {
                    "gpsValidated": True,
                    "gpsValidatedBy": "pytest",
                    "cadastralValidated": True,
                    "cadastralValidatedBy": "pytest",
                },
                "visualValidation": {"dp1": True, "dp2": True, "dp4": True},
            },
            "quotation": {
                "summary": {"powerKwc": power_kwc, "panelCount": panel_count},
                "items": [
                    {"designation": "Panneau photovoltaïque 500W", "quantity": panel_count, "category": "panel"},
                    {"designation": "Onduleur hybride", "quantity": 1, "category": "inverter"},
                ],
                "workDescription": "Pose et raccordement.",
            },
            "installation": {
                "withBattery": with_battery,
                "phase": phase,
                "mountingType": "surimposition",
                "installerCompany": "SCTD INDUSTRIES",
                "photos": [
                    {"fileName": "photo-proche-1.jpg", "distanceType": "proche"},
                    {"fileName": "photo-lointaine-1.jpg", "distanceType": "lointaine"},
                ],
            },
            "calepinageV41": {
                "summary": {"panelCount": panel_count, "areaM2": 36.5, "slopePercent": 25},
                "layoutId": "layout-auto-v1",
                "version": 1,
                "roofs": [
                    {
                        "id": "roof-1",
                        "points": [
                            {"x": 2.3518, "y": 48.8564},
                            {"x": 2.3524, "y": 48.8564},
                            {"x": 2.3524, "y": 48.8568},
                            {"x": 2.3518, "y": 48.8568},
                        ],
                    }
                ],
                "panels": [
                    {"center": {"x": 2.3520, "y": 48.8565}, "orientation": "portrait"},
                    {"center": {"x": 2.3522, "y": 48.8566}, "orientation": "portrait"},
                ],
            },
        },
    )


def test_dp_mairie_autonomous_e2e_pipeline_and_outputs() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "e2e")
        _seed_complete_state(client, project_id, power_kwc=6.0, with_battery=False, phase="monophase")

        response = client.post(f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-dp-autonomous", headers=HEADERS)
        assert response.status_code == 200
        payload = response.json()

        assert payload["ok"] is True
        assert payload["summary"]["pdfMairieComplet"] is True
        assert payload["summary"]["zipMairie"] is True

        manifest_path = Path(payload["documents"]["manifest"])
        assert manifest_path.exists()
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

        pipeline = manifest.get("pipeline")
        assert isinstance(pipeline, dict)
        for step, step_payload in pipeline.items():
            assert step_payload.get("status") in ALLOWED_PIPELINE

        assert Path(payload["documents"]["pdfMairieComplet"]).exists()
        assert Path(payload["documents"]["zipMairie"]).exists()


def test_dp_mairie_autonomous_version_persistence_after_second_run() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "version-persist")
        _seed_complete_state(client, project_id, power_kwc=9.0, with_battery=True, phase="triphase")

        first = client.post(f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-dp-autonomous", headers=HEADERS)
        second = client.post(f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-dp-autonomous", headers=HEADERS)

        assert first.status_code == 200
        assert second.status_code == 200
        assert first.json()["version"] == "V1"
        assert second.json()["version"] == "V2"
