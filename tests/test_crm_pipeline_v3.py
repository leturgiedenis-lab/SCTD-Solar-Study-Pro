from fastapi.testclient import TestClient

from backend.app import app


CRM_HEADERS = {
    "X-SCTD-User-Id": "pytest-user",
    "X-SCTD-Permissions": ",".join(
        [
            "crm.clients.read",
            "crm.clients.update",
            "crm.clients.create",
            "supplier.wattuneed.read",
        ]
    ),
}


def _create_client(client: TestClient, first_name: str, last_name: str) -> str:
    response = client.post(
        "/api/clients",
        json={"type_client": "PARTICULIER", "nom": last_name, "prenom": first_name},
    )
    assert response.status_code == 201
    return response.json()["id"]


def test_pipeline_status_move_and_search_filters() -> None:
    with TestClient(app) as client:
        client_id = _create_client(client, "Pipeline", "V3Search")

        patch_profile = client.patch(
            f"/api/crm/clients/v1/{client_id}/profile",
            headers=CRM_HEADERS,
            json={
                "installerName": "Equipe Delta",
                "installationPowerKwc": 8.1,
                "wattuneedReference": "WTN-V3-SEARCH",
                "paymentStatus": "En attente",
                "userName": "pytest",
            },
        )
        assert patch_profile.status_code == 200

        patch_status = client.patch(
            f"/api/crm/clients/v1/{client_id}/status",
            headers=CRM_HEADERS,
            json={"status": "Devis envoyé", "userName": "pytest"},
        )
        assert patch_status.status_code == 200

        table = client.get(
            "/api/crm/clients/v1?page=1&page_size=100&search_name=V3Search&search_wattuneed_ref=WTN-V3-SEARCH&installer=Equipe Delta&payment_state=En attente",
            headers=CRM_HEADERS,
        )
        assert table.status_code == 200
        rows = table.json()["rows"]
        target = next((row for row in rows if row["clientId"] == client_id), None)
        assert target is not None
        assert target["status"] == "Devis envoyé"


def test_pipeline_business_actions_and_folder_opening() -> None:
    with TestClient(app) as client:
        client_id = _create_client(client, "Pipeline", "V3Actions")

        planning = client.post(
            f"/api/crm/clients/v1/{client_id}/planning",
            headers=CRM_HEADERS,
            json={
                "date": "2026-08-02T08:00:00Z",
                "time": "08:00",
                "durationHours": 5,
                "installer": "Equipe V3",
                "team": "Team V3",
                "vehicle": "Van 9",
                "status": "Confirmée",
                "clientConfirmation": True,
                "userName": "pytest",
            },
        )
        assert planning.status_code == 200

        payment = client.post(
            f"/api/crm/clients/v1/{client_id}/payments",
            headers=CRM_HEADERS,
            json={
                "type": "Acompte",
                "amount": 1500,
                "method": "Virement",
                "reference": "PAY-V3-001",
                "status": "Partiel",
                "userName": "pytest",
            },
        )
        assert payment.status_code == 200

        sav = client.post(
            f"/api/crm/clients/v1/{client_id}/sav",
            headers=CRM_HEADERS,
            json={
                "priority": "Haute",
                "description": "SAV test V3",
                "status": "Nouveau",
                "userName": "pytest",
            },
        )
        assert sav.status_code == 200

        folder = client.get(f"/api/crm/clients/v1/{client_id}", headers=CRM_HEADERS)
        assert folder.status_code == 200
        body = folder.json()
        assert isinstance(body.get("planning"), list)
        assert isinstance(body.get("payments"), list)
        assert isinstance(body.get("sav"), list)


def test_clients_table_pagination_contract_for_large_lists() -> None:
    with TestClient(app) as client:
        for index in range(120):
            _create_client(client, "Perf", f"V3Perf{index:03d}")

        page_1 = client.get("/api/crm/clients/v1?page=1&page_size=100&search_name=V3Perf", headers=CRM_HEADERS)
        assert page_1.status_code == 200
        body_1 = page_1.json()
        assert body_1["page"] == 1
        assert body_1["pageSize"] == 100
        assert body_1["total"] >= 120
        assert len(body_1["rows"]) <= 100

        page_2 = client.get("/api/crm/clients/v1?page=2&page_size=100&search_name=V3Perf", headers=CRM_HEADERS)
        assert page_2.status_code == 200
        body_2 = page_2.json()
        assert body_2["page"] == 2
        assert len(body_2["rows"]) >= 20
