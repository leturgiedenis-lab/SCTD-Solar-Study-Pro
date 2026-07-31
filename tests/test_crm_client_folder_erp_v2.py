from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "crm-folder-v2-tester",
}


def _create_project(client: TestClient) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={"type_client": "PARTICULIER", "nom": "FolderERP", "prenom": "V2", "email_principal": "folder-v2@test.local"},
    )
    assert response.status_code == 201
    payload = response.json()
    return payload["etudes"][0]["projet"]["id"]


def test_erp_v2_sheet_contains_header_sidebar_and_15_tabs() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client)

        patch = client.patch(
            f"/api/internal/projects/{project_id}/state",
            headers=HEADERS,
            json={
                "sourceModule": "crm",
                "eventType": "client.updated",
                "actor": "crm-folder-v2-tester",
                "changes": {
                    "crm": {
                        "firstName": "Alice",
                        "lastName": "Martin",
                        "phone": "0600000000",
                        "email": "alice.martin@test.local",
                        "salesOwner": "Commercial Test"
                    }
                },
                "payload": {"origin": "test"}
            },
        )
        assert patch.status_code == 200

        sheet = client.get(f"/api/extensions/crm-v2/projects/{project_id}/client-sheet", headers=HEADERS)
        assert sheet.status_code == 200
        body = sheet.json()

        assert body["projectId"] == project_id
        assert isinstance(body.get("header"), dict)
        assert isinstance(body.get("sidebar"), dict)
        assert len(body.get("tabs") or []) == 15
        keys = {tab.get("key") for tab in (body.get("tabs") or [])}
        assert "client" in keys
        assert "singleLine" in keys
        assert "assistantIa" in keys
