from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update",
    "X-SCTD-User-Id": "pytest-dp-missing-persistence",
}


def _create_project(client: TestClient, label: str) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": f"DPPERS-{label}",
            "prenom": "Persist",
            "email_principal": f"dp-missing-persistence-{label}@test.local",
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
        "actor": "pytest-dp-missing-persistence",
        "modifiedAt": "2026-08-01T00:00:00Z",
        "values": values,
    }


def test_dp_missing_data_persistence_address_and_gps() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "addr-gps")

        address_response = client.patch(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/missing-data/siteAddress",
            headers=HEADERS,
            json=_patch_payload(
                project_id,
                "siteAddress",
                "address_site",
                {
                    "street": "10 Rue des Tests",
                    "postalCode": "44000",
                    "city": "Nantes",
                    "country": "France",
                },
            ),
        )
        assert address_response.status_code == 200, address_response.text

        gps_response = client.patch(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/missing-data/gps",
            headers=HEADERS,
            json=_patch_payload(
                project_id,
                "gps",
                "gps_map",
                {
                    "latitude": 47.2184,
                    "longitude": -1.5536,
                },
            ),
        )
        assert gps_response.status_code == 200, gps_response.text

        reloaded = client.get(f"/api/internal/projects/{project_id}/state", headers=HEADERS)
        assert reloaded.status_code == 200
        state = reloaded.json()["state"]

        assert state["site"]["address"]["line1"] == "10 Rue des Tests"
        assert state["site"]["address"]["postalCode"] == "44000"
        assert state["site"]["address"]["city"] == "Nantes"
        assert float(state["gps"]["latitude"]) == 47.2184
        assert float(state["gps"]["longitude"]) == -1.5536

        geo_validation = state.get("dpMairieV1", {}).get("geoValidation", {})
        assert geo_validation.get("gpsValidated") is True
