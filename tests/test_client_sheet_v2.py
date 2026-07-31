from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "client-sheet-v2-tester",
}


def _create_project(client: TestClient) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={"type_client": "PARTICULIER", "nom": "ClientSheet", "prenom": "V2"},
    )
    assert response.status_code == 201
    return response.json()["etudes"][0]["projet"]["id"]


def test_client_sheet_v2_returns_15_tabs() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client)
        response = client.get(f"/api/extensions/crm-v2/projects/{project_id}/client-sheet", headers=HEADERS)
        assert response.status_code == 200
        body = response.json()
        assert len(body["tabs"]) == 15
        assert isinstance(body.get("header"), dict)
        assert isinstance(body.get("sidebar"), dict)
        tab_keys = {tab["key"] for tab in body["tabs"]}
        assert "client" in tab_keys
        assert "assistantIa" in tab_keys
        assert "wattuneed" in tab_keys
        assert "singleLine" in tab_keys


def test_client_sheet_v2_patch_writes_through_orchestrator_state() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client)

        patch_resp = client.patch(
            f"/api/extensions/crm-v2/projects/{project_id}/client-sheet/client",
            headers=HEADERS,
            json={
                "actor": "client-sheet-v2-tester",
                "payload": {
                    "fullName": "Mme Dupont",
                    "email": "dupont@example.com",
                    "phone": "0600000000",
                },
            },
        )
        assert patch_resp.status_code == 200
        assert patch_resp.json()["eventType"] == "client.updated"

        read_resp = client.get(f"/api/internal/projects/{project_id}/state", headers=HEADERS)
        assert read_resp.status_code == 200
        state = read_resp.json()["state"]
        assert state["crm"]["fullName"] == "Mme Dupont"
        assert state["crm"]["email"] == "dupont@example.com"


def test_client_sheet_v2_rejects_unknown_tab_key() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client)
        response = client.patch(
            f"/api/extensions/crm-v2/projects/{project_id}/client-sheet/unknown-tab",
            headers=HEADERS,
            json={"actor": "x", "payload": {"x": 1}},
        )
        assert response.status_code == 400
