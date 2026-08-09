from __future__ import annotations

from pathlib import Path

from PIL import Image
from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "pytest-dp-images",
}


def _create_project(client: TestClient, label: str) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": f"DPIMG-{label}",
            "prenom": "Test",
            "email_principal": f"dp-img-{label}@test.local",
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
            "actor": "pytest-dp-images",
            "changes": changes,
            "payload": {"scenario": "images"},
        },
    )
    assert response.status_code == 200


def _seed_state(client: TestClient, project_id: str) -> None:
    _patch_state(
        client,
        project_id,
        {
            "crm": {"client": {"name": "Image Test", "address": "1 Rue Test 75001 Paris"}},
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
            "installation": {"phase": "monophase", "withBattery": False},
            "calepinageV41": {
                "summary": {"panelCount": 12, "areaM2": 30.0, "slopePercent": 25},
                "layoutId": "layout-images-v1",
                "version": 1,
                "roofs": [{"id": "roof-1", "points": [{"x": 2.3518, "y": 48.8564}, {"x": 2.3524, "y": 48.8564}, {"x": 2.3524, "y": 48.8568}, {"x": 2.3518, "y": 48.8568}]}],
                "panels": [{"center": {"x": 2.3520, "y": 48.8565}, "orientation": "portrait"}],
            },
        },
    )


def _assert_image_not_blank(path: Path) -> None:
    assert path.exists()
    with Image.open(path) as image:
        width, height = image.size
        assert width >= 800
        assert height >= 600
        extrema = image.convert("L").getextrema()
        assert extrema is not None
        lo, hi = extrema
        assert hi > lo, f"flat image: {path}"


def test_dp_mairie_visual_images_dimensions_and_non_blank() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "visual")
        _seed_state(client, project_id)
        response = client.post(f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-dp-images", headers=HEADERS)
        assert response.status_code == 200

        docs = response.json()["documents"]
        visual = docs.get("visualDelivery") or {}

        for key in ["dp1Png", "dp2Png", "dp4Png"]:
            assert key in visual and visual[key]
            _assert_image_not_blank(Path(visual[key]))
