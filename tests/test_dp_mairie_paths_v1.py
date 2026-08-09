from __future__ import annotations

import json
import mimetypes
import os
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "pytest-dp-paths",
}


def _create_project(client: TestClient, label: str) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": f"DPPATH-{label}",
            "prenom": "Test",
            "email_principal": f"dp-path-{label}@test.local",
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
            "actor": "pytest-dp-paths",
            "changes": changes,
            "payload": {"scenario": "paths"},
        },
    )
    assert response.status_code == 200


def _seed_state(client: TestClient, project_id: str) -> None:
    _patch_state(
        client,
        project_id,
        {
            "crm": {"client": {"name": "Path Test", "address": "1 Rue Test 75001 Paris"}},
            "gps": {"latitude": 48.8566, "longitude": 2.3522, "status": "VALIDE"},
            "site": {"address": {"line1": "1 Rue Test", "postalCode": "75001", "city": "Paris"}},
            "cadastre": {
                "validated": True,
                "selectedParcel": {
                    "section": "AB",
                    "number": "123",
                    "surface": 120.0,
                    "geometry": {"polygon": [{"x": 2.3515, "y": 48.8562}, {"x": 2.3527, "y": 48.8562}, {"x": 2.3527, "y": 48.8570}, {"x": 2.3515, "y": 48.8570}]},
                },
            },
            "dpMairieV1": {"geoValidation": {"gpsValidated": True, "cadastralValidated": True}, "visualValidation": {"dp1": True, "dp2": True, "dp4": True}},
            "quotation": {"summary": {"powerKwc": 6.0, "panelCount": 12}, "items": [{"designation": "Panneau", "quantity": 12, "category": "panel"}]},
            "installation": {"phase": "monophase", "withBattery": False, "photos": [{"fileName": "p1.jpg", "distanceType": "proche"}]},
            "calepinageV41": {
                "summary": {"panelCount": 12, "areaM2": 30.0, "slopePercent": 25},
                "layoutId": "layout-paths-v1",
                "version": 1,
                "roofs": [{"id": "roof-1", "points": [{"x": 2.3518, "y": 48.8564}, {"x": 2.3524, "y": 48.8564}, {"x": 2.3524, "y": 48.8568}, {"x": 2.3518, "y": 48.8568}]}],
                "panels": [{"center": {"x": 2.3520, "y": 48.8565}, "orientation": "portrait"}],
            },
        },
    )


def _assert_path_health(path_str: str) -> None:
    path = Path(path_str)
    assert path.exists(), f"missing path: {path}"
    assert path.stat().st_size > 0, f"empty file: {path}"
    assert os.access(path, os.R_OK), f"not readable: {path}"
    parent = path.parent
    assert parent.exists()
    assert os.access(parent, os.W_OK), f"parent not writable: {parent}"

    guessed, _ = mimetypes.guess_type(str(path))
    if path.suffix.lower() in {".pdf", ".json", ".zip", ".png", ".jpg", ".jpeg", ".svg", ".md"}:
        assert guessed is not None or path.suffix.lower() == ".md"

    text = str(path)
    assert "left:-22000px" not in text
    assert "C:/Users/ancien" not in text


def test_dp_mairie_paths_and_manifest_integrity() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "integrity")
        _seed_state(client, project_id)
        response = client.post(f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-dp-paths", headers=HEADERS)
        assert response.status_code == 200

        payload = response.json()
        docs = payload["documents"]

        keys = ["cerfaJson", "cerfaPdf", "pdfMairieComplet", "zipMairie", "manifest", "cerfaOfficialValidationReport"]
        for key in keys:
            _assert_path_health(docs[key])

        manifest = json.loads(Path(docs["manifest"]).read_text(encoding="utf-8"))
        assert manifest.get("projectId") == project_id
        assert isinstance(manifest.get("dpPiecesStatus"), dict)
        assert isinstance(manifest.get("depositReadiness"), dict)
        assert isinstance(manifest.get("pipeline"), dict)

        visual = docs.get("visualDelivery") or {}
        for key in ["dp1Png", "dp2Png", "dp4Png", "dp1Pdf", "dp2Pdf", "dp4Pdf", "dp1Svg", "dp2Svg", "dp4Svg"]:
            if key in visual and visual[key]:
                _assert_path_health(visual[key])
