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


def _create_client(client: TestClient, last_name: str = "CRMV2") -> str:
    response = client.post(
        "/api/clients",
        json={"type_client": "PARTICULIER", "nom": last_name, "prenom": "Pytest"},
    )
    assert response.status_code == 201
    return response.json()["id"]


def test_crm_clients_table_v2_returns_required_columns() -> None:
    with TestClient(app) as client:
        client_id = _create_client(client, "CRMV2Table")

        patch_response = client.patch(
            f"/api/crm/clients/v1/{client_id}/profile",
            headers=CRM_HEADERS,
            json={
                "installationPowerKwc": 6.5,
                "batteryLabel": "Batterie 10 kWh",
                "quoteTotalTtc": 12345.0,
                "wattuneedReference": "WTN-CRM-V2-001",
                "remainingToPay": 3500.0,
                "paymentStatus": "En attente",
                "serviceStatus": "Ouvert",
                "userName": "pytest",
            },
        )
        assert patch_response.status_code == 200

        response = client.get(
            "/api/crm/clients/v1?page=1&page_size=20&sort_by=installationPowerKwc&sort_dir=desc",
            headers=CRM_HEADERS,
        )
        assert response.status_code == 200

        rows = response.json()["rows"]
        target = next((row for row in rows if row["clientId"] == client_id), None)
        assert target is not None
        assert "status" in target
        assert "clientReference" in target
        assert "fullName" in target
        assert "phone" in target
        assert "city" in target
        assert "installationPowerKwc" in target
        assert "batteryLabel" in target
        assert "quoteAmountTtc" in target
        assert "wattuneedOrderReference" in target
        assert "paymentState" in target
        assert "savState" in target
        assert "updatedAt" in target


def test_crm_clients_v2_business_actions_and_folder_payload() -> None:
    with TestClient(app) as client:
        client_id = _create_client(client, "CRMV2Actions")

        status_response = client.patch(
            f"/api/crm/clients/v1/{client_id}/status",
            headers=CRM_HEADERS,
            json={"status": "Étude en cours", "userName": "pytest"},
        )
        assert status_response.status_code == 200

        planning_response = client.post(
            f"/api/crm/clients/v1/{client_id}/planning",
            headers=CRM_HEADERS,
            json={
                "date": "2026-08-01T09:00:00Z",
                "time": "09:00",
                "durationHours": 6,
                "installer": "Equipe A",
                "team": "Team 1",
                "vehicle": "Camion 3",
                "status": "Confirmée",
                "comment": "Test planif",
                "clientConfirmation": True,
                "userName": "pytest",
            },
        )
        assert planning_response.status_code == 200

        payment_response = client.post(
            f"/api/crm/clients/v1/{client_id}/payments",
            headers=CRM_HEADERS,
            json={
                "type": "Acompte",
                "expectedDate": "2026-08-05T00:00:00Z",
                "amount": 1200,
                "method": "Virement",
                "reference": "PAY-CRM-V2",
                "status": "En attente",
                "userName": "pytest",
            },
        )
        assert payment_response.status_code == 200

        sav_response = client.post(
            f"/api/crm/clients/v1/{client_id}/sav",
            headers=CRM_HEADERS,
            json={
                "priority": "Moyenne",
                "description": "Controle SAV",
                "status": "Nouveau",
                "userName": "pytest",
            },
        )
        assert sav_response.status_code == 200

        doc_response = client.post(
            f"/api/crm/clients/v1/{client_id}/documents",
            headers=CRM_HEADERS,
            json={
                "documentType": "devis",
                "label": "Document test CRM V2",
                "path": "crm/documents/test.pdf",
                "source": "crm",
                "userName": "pytest",
            },
        )
        assert doc_response.status_code == 200

        folder_response = client.get(f"/api/crm/clients/v1/{client_id}", headers=CRM_HEADERS)
        assert folder_response.status_code == 200
        folder = folder_response.json()

        assert "tabs" in folder
        assert len(folder["tabs"]) >= 10
        assert "planning" in folder
        assert "payments" in folder
        assert "sav" in folder
        assert "documents" in folder
        assert "history" in folder

        installer_payload_response = client.get(
            f"/api/crm/clients/v1/{client_id}/installer-dossier",
            headers=CRM_HEADERS,
        )
        assert installer_payload_response.status_code == 200
        installer_payload = installer_payload_response.json()
        if "warning" in installer_payload:
            assert "meta" in installer_payload
            assert "client" not in installer_payload
        else:
            assert "client" in installer_payload
            assert "materialPlanned" in installer_payload
            assert "pdfAttachments" in installer_payload
