from __future__ import annotations

from pathlib import Path

from pypdf import PdfReader
from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "pytest-dp-pdf",
}


def _create_project(client: TestClient, label: str) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": f"DPPDF-{label}",
            "prenom": "Test",
            "email_principal": f"dp-pdf-{label}@test.local",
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
            "actor": "pytest-dp-pdf",
            "changes": changes,
            "payload": {"scenario": "pdf-content"},
        },
    )
    assert response.status_code == 200


def _seed_state(client: TestClient, project_id: str) -> None:
    _patch_state(
        client,
        project_id,
        {
            "crm": {"client": {"name": "PDF Test", "address": "1 Rue Test 75001 Paris"}},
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
                "layoutId": "layout-pdf-v1",
                "version": 1,
                "roofs": [{"id": "roof-1", "points": [{"x": 2.3518, "y": 48.8564}, {"x": 2.3524, "y": 48.8564}, {"x": 2.3524, "y": 48.8568}, {"x": 2.3518, "y": 48.8568}]}],
                "panels": [{"center": {"x": 2.3520, "y": 48.8565}, "orientation": "portrait"}],
            },
        },
    )


def test_dp_mairie_pdf_has_pages_and_text_payload() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "content")
        _seed_state(client, project_id)
        response = client.post(f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-dp-pdf", headers=HEADERS)
        assert response.status_code == 200

        docs = response.json()["documents"]
        pdf_path = Path(docs["pdfMairieComplet"])
        assert pdf_path.exists()
        assert pdf_path.stat().st_size > 0

        reader = PdfReader(str(pdf_path))
        assert len(reader.pages) > 0

        extracted = []
        blank_count = 0
        for page in reader.pages:
            text = (page.extract_text() or "").strip()
            extracted.append(text)
            if not text:
                blank_count += 1

        assert any(len(text) > 10 for text in extracted)
        assert blank_count < len(reader.pages)
