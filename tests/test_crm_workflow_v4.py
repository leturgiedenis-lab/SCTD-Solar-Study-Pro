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


def _create_client(client: TestClient, last_name: str = "CRMV4") -> str:
    response = client.post(
        "/api/clients",
        json={"type_client": "PARTICULIER", "nom": last_name, "prenom": "Pytest"},
    )
    assert response.status_code == 201
    return response.json()["id"]


def test_v4_automation_is_triggered_on_signed_quote_status() -> None:
    with TestClient(app) as client:
        client_id = _create_client(client, "CRMV4Auto")

        status_response = client.patch(
            f"/api/crm/clients/v1/{client_id}/status",
            headers=CRM_HEADERS,
            json={"status": "Devis signé", "userName": "pytest"},
        )
        assert status_response.status_code == 200
        assert status_response.json().get("workflowV4") == "triggered"

        timeline_response = client.get(f"/api/crm/workflow/v4/clients/{client_id}/timeline", headers=CRM_HEADERS)
        assert timeline_response.status_code == 200
        timeline = timeline_response.json()
        assert timeline["count"] >= 1
        labels = [item["label"] for item in timeline["events"]]
        assert "Devis signé" in labels

        reminders_response = client.get(f"/api/crm/workflow/v4/reminders?client_id={client_id}", headers=CRM_HEADERS)
        assert reminders_response.status_code == 200
        reminders = reminders_response.json()
        assert reminders["count"] >= 1


def test_v4_manual_trigger_is_idempotent_and_exposes_business_modules() -> None:
    with TestClient(app) as client:
        client_id = _create_client(client, "CRMV4Manual")

        first_trigger = client.post(
            f"/api/crm/workflow/v4/clients/{client_id}/trigger-signed-quote",
            headers=CRM_HEADERS,
            json={"userName": "pytest"},
        )
        assert first_trigger.status_code == 200

        second_trigger = client.post(
            f"/api/crm/workflow/v4/clients/{client_id}/trigger-signed-quote",
            headers=CRM_HEADERS,
            json={"userName": "pytest"},
        )
        assert second_trigger.status_code == 200
        assert second_trigger.json()["clientId"] == client_id

        payment_link = client.post(
            f"/api/crm/workflow/v4/clients/{client_id}/payment-link",
            headers=CRM_HEADERS,
            json={"amount": 1200.0, "channel": "stripe"},
        )
        assert payment_link.status_code == 200
        payment_link_body = payment_link.json()
        assert payment_link_body["status"] == "ACTIVE"
        assert payment_link_body["linkUrl"].startswith("https://")

        invoice = client.post(
            f"/api/crm/workflow/v4/clients/{client_id}/invoice-placeholder",
            headers=CRM_HEADERS,
            json={"invoiceType": "ACOMPTE", "amountTtc": 1500.0, "amountHt": 1250.0},
        )
        assert invoice.status_code == 200
        invoice_body = invoice.json()
        assert invoice_body["pdfEngine"] == "PDF_V2_UNCHANGED"


def test_v4_dashboard_reports_and_security_modules() -> None:
    with TestClient(app) as client:
        client_id = _create_client(client, "CRMV4Dash")

        client.patch(
            f"/api/crm/clients/v1/{client_id}/status",
            headers=CRM_HEADERS,
            json={"status": "Devis signé", "userName": "pytest"},
        )

        dashboard = client.get("/api/crm/workflow/v4/dashboard/direction", headers=CRM_HEADERS)
        assert dashboard.status_code == 200
        dashboard_body = dashboard.json()
        assert "kpis" in dashboard_body
        assert "caSigned" in dashboard_body["kpis"]

        report_financial = client.get("/api/crm/workflow/v4/reports/financial", headers=CRM_HEADERS)
        assert report_financial.status_code == 200
        report_body = report_financial.json()
        assert report_body["export"]["engine"] == "PDF_V2_UNCHANGED"

        permission_snapshot = client.post(
            "/api/crm/workflow/v4/security/permission-snapshot",
            headers=CRM_HEADERS,
            json={"actor": "pytest", "permissions": ["crm.clients.read", "crm.clients.update"]},
        )
        assert permission_snapshot.status_code == 200

        journal = client.get("/api/crm/workflow/v4/security/journal?limit=20", headers=CRM_HEADERS)
        assert journal.status_code == 200
        assert journal.json()["count"] >= 1

        backup_register = client.post(
            "/api/crm/workflow/v4/security/backup",
            headers=CRM_HEADERS,
            json={"createdBy": "pytest", "filePath": "database/backups/pytest-backup.db", "fileSizeBytes": 4096},
        )
        assert backup_register.status_code == 200

        backup_status = client.get("/api/crm/workflow/v4/security/backup", headers=CRM_HEADERS)
        assert backup_status.status_code == 200
        backup_status_body = backup_status.json()
        assert backup_status_body["status"] == "OK"
        assert backup_status_body["latest"]["filePath"] == "database/backups/pytest-backup.db"
