from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update",
    "X-SCTD-User-Id": "pytest-dp-missing-editors",
}


ROOT = Path(__file__).resolve().parents[1]
TEST_IMG = ROOT / "frontend" / "assets" / "test-900x900.png"


def _create_project(client: TestClient, label: str) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": f"DPEDIT-{label}",
            "prenom": "Editor",
            "email_principal": f"dp-missing-editors-{label}@test.local",
            "telephone_principal": "0102030405",
        },
    )
    assert response.status_code == 201
    return response.json()["etudes"][0]["projet"]["id"]


def _patch_payload(project_id: str, code: str, editor_type: str, values: dict) -> dict:
    return {
        "missingItemCode": code,
        "editorType": editor_type,
        "dpProjectId": project_id,
        "projectId": project_id,
        "clientId": "",
        "quoteId": "",
        "layoutId": "",
        "source": "pytest",
        "actor": "pytest-dp-missing-editors",
        "modifiedAt": "2026-08-01T00:00:00Z",
        "values": values,
    }


def test_dp_missing_data_photo_editor_route_multipart() -> None:
    assert TEST_IMG.exists(), f"Image fixture missing: {TEST_IMG}"

    with TestClient(app) as client:
        project_id = _create_project(client, "photo")
        with TEST_IMG.open("rb") as handle:
            response = client.post(
                f"/api/extensions/dp-mairie-v1/projects/{project_id}/missing-data/photo",
                headers=HEADERS,
                files={"image": ("test-900x900.png", handle.read(), "image/png")},
                data={
                    "missingItemCode": "photoInsertion",
                    "editorType": "photo_upload",
                    "dpProjectId": project_id,
                    "projectId": project_id,
                    "clientId": "",
                    "quoteId": "",
                    "layoutId": "",
                    "source": "pytest",
                    "actor": "pytest-dp-missing-editors",
                    "comment": "Photo de test",
                    "category": "photoInsertion",
                    "photoDate": "2026-08-01",
                },
            )

        assert response.status_code == 200, response.text
        body = response.json()
        assert body["ok"] is True
        assert body["missingItemCode"] == "photoInsertion"
        assert "DP6" in body.get("regeneratedPieces", [])

        state_response = client.get(f"/api/internal/projects/{project_id}/state", headers=HEADERS)
        assert state_response.status_code == 200
        photos = state_response.json()["state"].get("photos", [])
        assert isinstance(photos, list)
        assert len(photos) >= 1
        assert any((p.get("distanceType") == "photoInsertion") for p in photos if isinstance(p, dict))


def test_dp_missing_data_validation_error_keeps_400() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "validation")
        response = client.patch(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/missing-data/gps",
            headers=HEADERS,
            json=_patch_payload(project_id, "gps", "gps_map", {"latitude": "abc", "longitude": 2.3}),
        )
        assert response.status_code == 400
        assert "coordonnees" in response.text.lower() or "gps" in response.text.lower()
